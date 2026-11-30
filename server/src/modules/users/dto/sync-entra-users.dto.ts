import { IsBoolean, IsOptional } from 'class-validator';

export class SyncEntraUsersDto {
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;

  @IsOptional()
  @IsBoolean()
  matchByUsername?: boolean;
}
