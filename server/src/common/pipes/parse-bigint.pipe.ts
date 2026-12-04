import { Injectable, type PipeTransform } from '@nestjs/common';
import { AppException } from '../errors/app-exception';
import { isBigIntId } from './bigint-id';

@Injectable()
export class ParseBigIntPipe implements PipeTransform<string, bigint> {
  transform(value: string): bigint {
    if (isBigIntId(value)) return BigInt(value);
    throw new AppException(400, 'VALIDATION_FAILED', 'รหัสอ้างอิงไม่ถูกต้อง');
  }
}
