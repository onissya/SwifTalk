import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy', () => {
  it('fails without JWT_SECRET', () => {
    const original = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;

    try {
      expect(() => new JwtStrategy()).toThrow('JWT_SECRET is not defined');
    } finally {
      if (original === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = original;
    }
  });
});
