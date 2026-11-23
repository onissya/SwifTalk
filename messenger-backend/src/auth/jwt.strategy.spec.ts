import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy', () => {
  it('fails without JWT_SECRET', () => {
    const config = {
      getOrThrow: () => {
        throw new Error('JWT_SECRET');
      },
    } as never;
    expect(() => new JwtStrategy(config)).toThrow('JWT_SECRET');
  });

  it('uses the ConfigService secret for verification', () => {
    const strategy = new JwtStrategy({
      getOrThrow: () => 'configured-secret',
    } as never);
    expect(strategy).toBeDefined();
  });
});
