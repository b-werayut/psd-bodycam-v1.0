import { IsString, MaxLength } from 'class-validator';

export class QueryHistoryDto {
  @IsString()
  @MaxLength(40)
  from!: string;

  @IsString()
  @MaxLength(40)
  to!: string;
}
