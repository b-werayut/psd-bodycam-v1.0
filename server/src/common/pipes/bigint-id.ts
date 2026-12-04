import { registerDecorator, type ValidationOptions } from 'class-validator';

export const MAX_BIGINT = 9223372036854775807n;

export function isBigIntId(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,19}$/.test(value) && BigInt(value) <= MAX_BIGINT;
}

export function IsCanonicalBigIntId(options?: ValidationOptions) {
  return (target: object, propertyName: string): void => {
    registerDecorator({
      name: 'isCanonicalBigIntId',
      target: target.constructor,
      propertyName,
      options,
      validator: {
        validate: (value: unknown) => isBigIntId(value) && /^[1-9]/.test(value),
        defaultMessage: () => 'each value in $property must be a positive integer id within bigint range',
      },
    });
  };
}
