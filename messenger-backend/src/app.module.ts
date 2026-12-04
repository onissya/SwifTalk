import { Module } from '@nestjs/common';
import { UserModule } from './user/user.module';
import { PrismaModule } from './prisma.module';
import { AuthModule } from './auth/auth.module';
import { ChatModule } from './chat/chat.module';
import { MessagesModule } from './messages/messages.module';
import { RealtimeModule } from './realtime/realtime.module';
import { HealthModule } from './health/health.module';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './config/env.validation';
import { RedisModule } from './redis/redis.module';
import { CsrfModule } from './common/csrf/csrf.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    UserModule,
    PrismaModule,
    AuthModule,
    ChatModule,
    MessagesModule,
    RealtimeModule,
    HealthModule,
    RedisModule,
    CsrfModule,
  ],
})
export class AppModule {}
