import { IsByteLength, IsString, Matches } from 'class-validator';

export class DownloadTicketDto {
  @IsString()
  @IsByteLength(5, 255)
  @Matches(/^[^<>:"/\\|?*\p{Cc}\p{Cs}]+\.mp4$/u)
  fileName!: string;
}
