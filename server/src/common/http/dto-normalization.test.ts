import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { MobileDeviceDto } from '../../modules/auth/dto/mobile-device.dto';
import { UpdateUserDeviceDto } from '../../modules/auth/dto/update-user-device.dto';
import { CreateUserDto } from '../../modules/users/dto/create-user.dto';

describe('HTTP input normalization', () => {
  const user = { username: ' Camera.Operator ', firstName: ' Pat ', lastName: ' Example ', roleCode: 'OPERATOR', employeeCode: 'EMP-123' };
  const device = { installationId: '05eded88-f1ee-4a02-8e74-0cd4a28e713e', platform: 1 };

  it('trims user profile fields and treats a blank optional string as omitted', () => {
    const dto = plainToInstance(CreateUserDto, { ...user, email: ' operator@example.test ', phone: '  ', bookingEmployeeRef: ' EMP-123 ' });
    expect(dto).toMatchObject({
      username: 'Camera.Operator', firstName: 'Pat', lastName: 'Example', email: 'operator@example.test', bookingEmployeeRef: 'EMP-123',
    });
    expect(dto.phone).toBeUndefined();
    expect(validateSync(dto)).toEqual([]);
  });

  it('rejects numeric required and optional text instead of coercing them', () => {
    const dto = plainToInstance(CreateUserDto, { ...user, firstName: 5, phone: 42 });
    expect(validateSync(dto).map((error) => error.property)).toEqual(['firstName', 'phone']);
  });

  it.each([['  Camera  ', 'Camera'], ['  ', undefined]])('normalizes a registered device name supplied as %j', (input, output) => {
    const dto = plainToInstance(MobileDeviceDto, { ...device, deviceName: input });
    expect(dto.deviceName).toBe(output);
    expect(validateSync(dto)).toEqual([]);
  });

  it('rejects a numeric device name for registration and update', () => {
    const registration = plainToInstance(MobileDeviceDto, { ...device, deviceName: 42 });
    const update = plainToInstance(UpdateUserDeviceDto, { deviceName: 42 });
    expect(validateSync(registration).map((error) => error.property)).toEqual(['deviceName']);
    expect(validateSync(update).map((error) => error.property)).toEqual(['deviceName']);
  });

  it('retains an explicitly cleared name on update', () => {
    const dto = plainToInstance(UpdateUserDeviceDto, { deviceName: '   ' });
    expect(dto.deviceName).toBe('');
    expect(validateSync(dto)).toEqual([]);
  });
});
