import { Strategy } from 'passport-jwt';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { AUTH_COOKIE_NAME } from './auth-cookie';
import { Request } from 'express';

type JwtPayload = {
  sub: number;
  username: string;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(configService: ConfigService) {
    super({
      jwtFromRequest: (
        request: Request & { cookies?: Record<string, string> },
      ) => {
        const cookies = request.cookies as unknown as
          | Record<string, string>
          | undefined;
        const token = cookies?.[AUTH_COOKIE_NAME];
        return typeof token === 'string' ? token : null;
      },
      ignoreExpiration: false,
      algorithms: ['HS256'],
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  validate(payload: JwtPayload) {
    return { userId: payload.sub, username: payload.username };
  }
}
