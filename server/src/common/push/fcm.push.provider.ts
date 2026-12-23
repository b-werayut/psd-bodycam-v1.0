import { Logger } from '@nestjs/common';
import { createSign } from 'node:crypto';
import { isRecord } from '../validation/record';
import { resolveFcmCredentials, type FcmCredentials } from './fcm-credentials';
import type { PushMessage, PushProvider, PushResult } from './push-provider.interface';
import { errorMessage } from '../errors/describe-error';
import { parseJson } from '../validation/json';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const RENEW_MARGIN_MS = 5 * 60_000;
const BATCH_SIZE = 10;
const DEFAULT_TIMEOUT_MS = 10_000;
const FCM_ERROR_TYPE = 'type.googleapis.com/google.firebase.fcm.v1.FcmError';
const BAD_REQUEST_TYPE = 'type.googleapis.com/google.rpc.BadRequest';
const TOKEN_FIELD = 'message.token';
const INVALID_TOKEN_MESSAGE = /registration token/i;

type SendOutcome = 'ok' | 'invalid' | 'error';

export class FcmPushProvider implements PushProvider {
  private readonly logger = new Logger(FcmPushProvider.name);
  private credentials: FcmCredentials | null = null;
  private accessToken: { value: string; expiresAt: number } | null = null;

  constructor(private readonly env: NodeJS.ProcessEnv = process.env) {}

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    const result: PushResult = { sent: 0, failed: 0, invalidTokens: [] };
    if (tokens.length === 0) return result;

    const { projectId } = this.resolveCredentials();
    const accessToken = await this.getAccessToken();
    const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;

    for (let i = 0; i < tokens.length; i += BATCH_SIZE) {
      const batch = tokens.slice(i, i + BATCH_SIZE);
      const outcomes = await Promise.all(batch.map(async (token) => ({
        token,
        outcome: await this.sendOne(url, accessToken, token, message),
      })));
      outcomes.forEach(({ token, outcome }) => {
        if (outcome === 'ok') {
          result.sent++;
          return;
        }
        result.failed++;
        if (outcome === 'invalid') result.invalidTokens.push(token);
      });
    }
    return result;
  }

  private async sendOne(url: string, accessToken: string, token: string, message: PushMessage): Promise<SendOutcome> {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: message.title, body: message.body },
            data: message.data,
            android: { priority: 'high' },
            apns: { headers: { 'apns-priority': '10' } },
          },
        }),
        signal: AbortSignal.timeout(this.timeoutMs()),
      });
      if (res.ok) return 'ok';

      const text = await res.text();
      if (isInvalidTokenError(text)) {
        this.logger.warn(`FCM rejected a token (${res.status}), so it will be revoked`);
        return 'invalid';
      }
      this.logger.error(`FCM answered ${res.status}: ${text.slice(0, 300)}`);
      return 'error';
    } catch (error) {
      this.logger.error(`Sending push failed: ${errorMessage(error)}`);
      return 'error';
    }
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAt - RENEW_MARGIN_MS > Date.now()) return this.accessToken.value;

    const { clientEmail, privateKey } = this.resolveCredentials();
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: signJwt(clientEmail, privateKey),
      }),
      signal: AbortSignal.timeout(this.timeoutMs()),
    });
    if (!res.ok) throw new Error(`FCM access token request failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    const body: unknown = await res.json();
    if (!isRecord(body) || typeof body.access_token !== 'string' || !body.access_token.trim()) {
      throw new Error('FCM did not return an access_token');
    }

    const expiresIn = body.expires_in ?? 3600;
    if (typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new Error('FCM returned an invalid expires_in');
    }
    this.accessToken = { value: body.access_token, expiresAt: Date.now() + expiresIn * 1000 };
    this.logger.debug(`New FCM access token (expires_in=${expiresIn})`);
    return this.accessToken.value;
  }

  private resolveCredentials(): FcmCredentials {
    this.credentials ??= resolveFcmCredentials(this.env);
    return this.credentials;
  }

  private timeoutMs(): number {
    const value = Number(this.env.FCM_TIMEOUT_MS);
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_TIMEOUT_MS;
  }
}

export function isInvalidTokenError(body: string): boolean {
  const error = parseErrorBody(body);
  if (!error) return false;
  const details: Record<string, unknown>[] = Array.isArray(error.details) ? error.details.filter(isRecord) : [];
  const errorCode = details.find((d) => d['@type'] === FCM_ERROR_TYPE)?.errorCode;
  if (errorCode === 'UNREGISTERED') return true;
  if (errorCode !== 'INVALID_ARGUMENT') return false;

  const violations: unknown[] = details
    .filter((d) => d['@type'] === BAD_REQUEST_TYPE)
    .flatMap((d) => d.fieldViolations ?? []);
  if (violations.length > 0) return violations.every((v) => isRecord(v) && v.field === TOKEN_FIELD);
  return typeof error.message === 'string' && INVALID_TOKEN_MESSAGE.test(error.message);
}

function parseErrorBody(body: string): Record<string, unknown> | null {
  const parsed = parseJson(body);
  return isRecord(parsed) && isRecord(parsed.error) ? parsed.error : null;
}

export function signJwt(clientEmail: string, privateKey: string, now = Date.now()): string {
  const issuedAt = Math.floor(now / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64Url(JSON.stringify({ iss: clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: issuedAt, exp: issuedAt + 3600 }));
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(privateKey).toString('base64url');
  return `${header}.${claims}.${signature}`;
}

const base64Url = (value: string) => Buffer.from(value, 'utf8').toString('base64url');
