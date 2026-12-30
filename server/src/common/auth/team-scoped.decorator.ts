import { SetMetadata } from '@nestjs/common';

export const TEAM_SCOPED_KEY = 'teamScoped';

export type TeamSession = 'phone' | 'any';

export const TeamScoped = (session: TeamSession = 'phone') => SetMetadata(TEAM_SCOPED_KEY, session);
