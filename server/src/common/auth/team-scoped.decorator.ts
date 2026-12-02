import { SetMetadata } from '@nestjs/common';

export const TEAM_SCOPED_KEY = 'teamScoped';

export const TeamScoped = () => SetMetadata(TEAM_SCOPED_KEY, true);
