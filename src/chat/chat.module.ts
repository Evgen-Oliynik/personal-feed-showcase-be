import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AiModule } from '../ai/ai.module.js';
import { ChatService } from '../ai/chat.service.js';
import type { AppConfig } from '../config/config.js';
import { FeedModule } from '../feed/feed.module.js';
import { ChatController } from './chat.controller.js';

export const CHAT_RATE_LIMIT_MESSAGE =
  "You've reached request limit, try later";

@Module({
  imports: [
    AiModule,
    FeedModule,
    // Counts per client IP (`req.ip`); only ChatController applies the guard.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => ({
        throttlers: [
          {
            limit: config.get('CHAT_RATE_LIMIT', { infer: true }),
            ttl: config.get('CHAT_RATE_WINDOW_SEC', { infer: true }) * 1000,
          },
        ],
        errorMessage: CHAT_RATE_LIMIT_MESSAGE,
      }),
    }),
  ],
  controllers: [ChatController],
  providers: [ChatService],
})
export class ChatModule {}
