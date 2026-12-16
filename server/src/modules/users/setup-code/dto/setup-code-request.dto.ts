import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class SetupCodeRequestDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  username!: string;
}
