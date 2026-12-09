import { readFileSync } from 'node:fs';

export type FcmCredentials = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

export function resolveFcmCredentials(env: NodeJS.ProcessEnv = process.env): FcmCredentials {
  const file = env.FCM_SERVICE_ACCOUNT_FILE?.trim();
  if (file) return fromJson(readServiceAccountFile(file), `service account file ${file}`);

  const inline = env.FCM_SERVICE_ACCOUNT_JSON?.trim();
  if (inline) return fromJson(parseJson(inline, 'FCM_SERVICE_ACCOUNT_JSON'), 'FCM_SERVICE_ACCOUNT_JSON');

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
  return parseJson(raw, `service account file ${path}`);
}

function parseJson(raw: string, source: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error(`${source} is not valid JSON`);
  }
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
