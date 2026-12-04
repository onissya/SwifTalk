import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, RedisClientType } from 'redis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: RedisClientType;
  private connectPromise?: Promise<void>;

  constructor(config: ConfigService) {
    this.client = createClient({
      url: config.getOrThrow<string>('REDIS_URL'),
      socket: {
        connectTimeout: 2_000,
        reconnectStrategy: (retries) => Math.min(100 * 2 ** retries, 2_000),
      },
    });
    this.client.on('error', () => undefined);
  }

  private async withTimeout<T>(operation: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Redis operation timed out')),
            2_000,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async ensureConnected(): Promise<void> {
    if (!this.client.isOpen) {
      this.connectPromise ??= this.client
        .connect()
        .then(() => undefined)
        .catch((error: unknown) => {
          this.connectPromise = undefined;
          throw error;
        });
      await this.withTimeout(this.connectPromise);
    }
  }

  async run<T>(operation: (client: RedisClientType) => Promise<T>): Promise<T> {
    await this.ensureConnected();
    return this.withTimeout(operation(this.client));
  }

  async ping(): Promise<void> {
    const result = await this.run((client) => client.ping());
    if (result !== 'PONG') throw new Error('Redis ping failed');
  }

  onModuleDestroy(): void {
    if (this.client.isOpen) this.client.destroy();
  }
}
