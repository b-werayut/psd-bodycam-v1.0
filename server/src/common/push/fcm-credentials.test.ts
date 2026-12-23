import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveFcmCredentials } from './fcm-credentials';

const SA = {
  type: 'service_account',
  project_id: 'bodycam-mobile',
  client_email: 'push@bodycam-mobile.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n',
};

function writeServiceAccount(content: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), 'fcm-sa-'));
  const path = join(dir, 'service_account.json');
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content), 'utf8');
  return path;
}

describe('resolveFcmCredentials', () => {
  it('reads service account file', () => {
    const creds = resolveFcmCredentials({ FCM_SERVICE_ACCOUNT_FILE: writeServiceAccount(SA) });
    expect(creds).toEqual({
      projectId: 'bodycam-mobile',
      clientEmail: SA.client_email,
      privateKey: SA.private_key.trim(),
    });
  });

  it('the file wins over the separate variables', () => {
    const creds = resolveFcmCredentials({ FCM_SERVICE_ACCOUNT_FILE: writeServiceAccount(SA), FCM_PROJECT_ID: 'other' });
    expect(creds.projectId).toBe('bodycam-mobile');
  });

  it('unreadable file names the variable to check', () => {
    expect(() => resolveFcmCredentials({ FCM_SERVICE_ACCOUNT_FILE: '/missing/service_account.json' })).toThrow(
      /cannot read the Firebase service account file .* Check FCM_SERVICE_ACCOUNT_FILE/,
    );
  });

  it('file that is not JSON', () => {
    expect(() => resolveFcmCredentials({ FCM_SERVICE_ACCOUNT_FILE: writeServiceAccount('{ not json') })).toThrow(/is not valid JSON/);
  });

  it('missing fields error', () => {
    expect(() => resolveFcmCredentials({ FCM_SERVICE_ACCOUNT_FILE: writeServiceAccount({ project_id: 'x' }) })).toThrow(
      /missing fields: client_email, private_key/,
    );
  });

  it('lists every missing field, project_id included', () => {
    expect(() => resolveFcmCredentials({ FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({ ...SA, project_id: ' ' }) })).toThrow(
      'FCM_SERVICE_ACCOUNT_JSON is missing fields: project_id',
    );
  });

  it('inline json', () => {
    expect(resolveFcmCredentials({ FCM_SERVICE_ACCOUNT_JSON: JSON.stringify(SA) }).projectId).toBe('bodycam-mobile');
  });

  it('triplet with escaped newlines', () => {
    const creds = resolveFcmCredentials({
      FCM_PROJECT_ID: 'p',
      FCM_CLIENT_EMAIL: 'e@x.iam.gserviceaccount.com',
      FCM_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nAAAA\\n-----END PRIVATE KEY-----\\n',
    });
    expect(creds.privateKey.split('\n').length).toBeGreaterThan(2);
    expect(creds.privateKey).not.toContain('\\n');
  });

  it('nothing set asks for FCM_SERVICE_ACCOUNT_FILE', () => {
    expect(() => resolveFcmCredentials({})).toThrow(/FCM_SERVICE_ACCOUNT_FILE/);
  });
});

it.each(['null', '42', '["a"]'])('JSON %s that is not an object names its source', (raw) => {
  expect(() => resolveFcmCredentials({ FCM_SERVICE_ACCOUNT_JSON: raw })).toThrow('FCM_SERVICE_ACCOUNT_JSON is not a JSON object');
});
