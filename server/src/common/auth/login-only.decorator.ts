import { SetMetadata } from '@nestjs/common';

export const LOGIN_ONLY_KEY = 'loginOnly';

export const LoginOnly = () => SetMetadata(LOGIN_ONLY_KEY, true);
