export function isPasswordLoginEnabled(env: NodeJS.ProcessEnv): boolean {
  return (env.AUTH_PASSWORD_LOGIN_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
}
