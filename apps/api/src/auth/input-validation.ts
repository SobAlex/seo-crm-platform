import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';

export abstract class StrictAuthInput {}

export function requestValidation() {
  const standard = new ValidationPipe({ whitelist: true, transform: true });
  const strict = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
  return {
    transform(value: unknown, metadata: ArgumentMetadata) {
      const strictInput = metadata.type === 'body' && metadata.metatype?.prototype instanceof StrictAuthInput;
      return (strictInput ? strict : standard).transform(value, metadata);
    },
  };
}
