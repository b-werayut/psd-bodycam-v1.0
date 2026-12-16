import { IsNotEmpty, IsString, Length, MaxLength } from 'class-validator';

export class SetupPasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  username!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  setupCode!: string;

  @IsString()
  @Length(10, 200, { message: 'รหัสผ่านใหม่ต้องยาว 10–200 ตัวอักษร' })
  newPassword!: string;
}
