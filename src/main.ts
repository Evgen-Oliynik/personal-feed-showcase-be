import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module.js';
import type { AppConfig } from './config/config.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get<ConfigService<AppConfig, true>>(ConfigService);
  // The web client reads Retry-After on a 429 from POST /chat.
  app.enableCors({
    origin: config.get('FRONTEND_ORIGIN'),
    exposedHeaders: ['Retry-After'],
  });
  await app.listen(config.get('PORT'));
}
await bootstrap();
