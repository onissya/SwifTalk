import { Module } from '@nestjs/common';
import { RedisModule } from '../redis/redis.module';
import { RealtimeService } from './realtime.service';
import { PresenceService } from './presence.service';

@Module({
  imports: [RedisModule],
  providers: [RealtimeService, PresenceService],
  exports: [RealtimeService, PresenceService],
})
export class RealtimeModule {}
