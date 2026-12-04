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

  it('rate limits login requests', () => {
    const loginMethod: unknown = Object.getOwnPropertyDescriptor(
      AuthController.prototype,
      'login',
    )?.value;
    if (typeof loginMethod !== 'function')
      throw new Error('Login handler is missing');
    const guards: unknown = Reflect.getMetadata(GUARDS_METADATA, loginMethod);
    expect(guards).toContain(ThrottlerGuard);
  });

  it('disconnects this user’s sockets and clears the session on logout', () => {
    const disconnectUser = jest.fn();
    const clearCookie = jest.fn();
    const controller = new AuthController(
      {} as never,
      {} as never,
      {} as never,
      { getOrThrow: () => false } as never,
      { disconnectUser } as never,
    );

    controller.logout(
      { user: { userId: 42 } } as never,
      { clearCookie } as never,
    );

    expect(disconnectUser).toHaveBeenCalledWith(42);
    expect(clearCookie).toHaveBeenCalledWith('swifttalk_session', {
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/',
    });
  });
});
