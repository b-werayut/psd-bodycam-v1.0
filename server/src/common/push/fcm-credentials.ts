import { readFileSync } from 'node:fs';
import { isRecord } from '../validation/record';
import { parseJson } from '../validation/json';

export type FcmCredentials = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

export function resolveFcmCredentials(env: NodeJS.ProcessEnv = process.env): FcmCredentials {
  const file = env.FCM_SERVICE_ACCOUNT_FILE?.trim();
  if (file) return fromJson(readServiceAccountFile(file), `service account file ${file}`);

  const inline = env.FCM_SERVICE_ACCOUNT_JSON?.trim();
  if (inline) return fromJson(parseJsonObject(inline, 'FCM_SERVICE_ACCOUNT_JSON'), 'FCM_SERVICE_ACCOUNT_JSON');

  return {
    projectId: requireEnv(env, 'FCM_PROJECT_ID'),
    clientEmail: requireEnv(env, 'FCM_CLIENT_EMAIL'),
    privateKey: normalizeKey(requireEnv(env, 'FCM_PRIVATE_KEY')),
  };
}

function readServiceAccountFile(path: string): Record<string, unknown> {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    throw new Error(`cannot read the Firebase service account file ${path}. Check FCM_SERVICE_ACCOUNT_FILE`);
  }
  return parseJsonObject(raw, `service account file ${path}`);
}

function parseJsonObject(raw: string, source: string): Record<string, unknown> {
  const parsed = parseJson(raw);
  if (parsed === undefined) throw new Error(`${source} is not valid JSON`);
  if (!isRecord(parsed)) throw new Error(`${source} is not a JSON object`);
  return parsed;
}

function fromJson(json: Record<string, unknown>, source: string): FcmCredentials {
  const projectId = str(json.project_id);
  const clientEmail = str(json.client_email);
  const privateKey = str(json.private_key);
  const missing = [
    projectId ? null : 'project_id',
    clientEmail ? null : 'client_email',
    privateKey ? null : 'private_key',
  ].filter((name): name is string => name !== null);
  if (missing.length) throw new Error(`${source} is missing fields: ${missing.join(', ')}`);
  return { projectId, clientEmail, privateKey: normalizeKey(privateKey) };
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const normalizeKey = (key: string): string => key.replace(/\\n/g, '\n');

function requireEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`FCM credentials are not set. Set FCM_SERVICE_ACCOUNT_FILE to the path of service_account.json, or set ${name}`);
  }
  return value;
}
