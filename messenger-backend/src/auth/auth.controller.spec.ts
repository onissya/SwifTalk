import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AuthController } from './auth.controller';

describe('AuthController', () => {
  it('rate limits registration requests', () => {
    const registerMethod: unknown = Object.getOwnPropertyDescriptor(
      AuthController.prototype,
      'register',
    )?.value;
    if (typeof registerMethod !== 'function') {
      throw new Error('Registration handler is missing');
    }
    const guards: unknown = Reflect.getMetadata(
      GUARDS_METADATA,
      registerMethod,
    );

    expect(guards).toContain(ThrottlerGuard);
  });
});
