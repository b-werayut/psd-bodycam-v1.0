import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsNotEmpty, IsOptional, IsString, Length, Matches, MaxLength, ValidateIf } from 'class-validator';

const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

export class UpdateUserDto {
  @Transform(trimmed)
  @ValidateIf((o: UpdateUserDto) => o.username !== undefined)
  @IsString()
  @Length(3, 50)
  @Matches(/^[A-Za-z0-9._@-]+$/, { message: 'ชื่อผู้ใช้ใช้ได้เฉพาะ a–z, 0–9 และ . _ @ -' })
  username?: string;

  @Transform(trimmed)
  @ValidateIf((o: UpdateUserDto) => o.firstName !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  firstName?: string;

  @Transform(trimmed)
  @ValidateIf((o: UpdateUserDto) => o.lastName !== undefined)
  @IsString()
  @MaxLength(200)
  lastName?: string;

  @Transform(emptyToNull)
  @ValidateIf((o: UpdateUserDto) => o.email !== null && o.email !== undefined)
  @IsEmail()
  @MaxLength(200)
  email?: string | null;

  @Transform(emptyToNull)
  @ValidateIf((o: UpdateUserDto) => o.phone !== null && o.phone !== undefined)
  @IsString()
  @MaxLength(30)
  phone?: string | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  roleCode?: string;

  @IsOptional()
  @IsString()
  @Length(10, 200, { message: 'รหัสผ่านต้องยาว 10–200 ตัวอักษร' })
  password?: string;

  @Transform(emptyToNull)
  @ValidateIf((o: UpdateUserDto) => o.azureObjectId !== null && o.azureObjectId !== undefined)
  @IsString()
  @MaxLength(64)
  azureObjectId?: string | null;

  @ValidateIf((o: UpdateUserDto) => o.ssoEnabled !== undefined)
  @IsBoolean()
  ssoEnabled?: boolean;

  @Transform(emptyToNull)
  @ValidateIf((o: UpdateUserDto) => o.bookingEmployeeRef !== null && o.bookingEmployeeRef !== undefined)
  @IsString()
  @MaxLength(64)
  bookingEmployeeRef?: string | null;

  @Transform(emptyToNull)
  @ValidateIf((o: UpdateUserDto) => o.employeeCode !== null && o.employeeCode !== undefined)
  @IsString()
  @Length(1, 32, { message: 'รหัสพนักงานยาวได้ไม่เกิน 32 ตัวอักษร' })
  employeeCode?: string | null;
}
