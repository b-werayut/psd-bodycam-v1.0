import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class AzureLoginDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(20_000)
  idToken!: string;
}
