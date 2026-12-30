import { accessTokenSecret } from '../auth/access-token';
import { isPlaceholder, PLACEHOLDER_REASON } from './placeholder';

const SIGNING_SECRETS = ['JWT_ACCESS_SECRET', 'STREAM_URL_SECRET'] as const;

export function assertSigningSecrets(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== 'production') return;
  accessTokenSecret(env);
  const example = SIGNING_SECRETS.find((name) => isPlaceholder(env[name]));
  if (example) {
    throw new Error(
      `${example} ${PLACEHOLDER_REASON}, so anyone who has read that file could sign in as any user. ` +
        'Set a random value of at least 32 characters',
    );
  }
}
