import { validateCronExpression } from 'cron';
import { z } from 'zod';

const flag = z
  .enum(['1', 'true', '0', 'false', ''])
  .default('false')
  .transform((v) => v === '1' || v === 'true');

const optionalString = z.string().min(1).optional();

export const configSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  FRONTEND_ORIGIN: z.string().min(1).default('http://localhost:3000'),
  DATABASE_PATH: z.string().min(1).default('./data/feed.db'),
  FAKE_EXTERNALS: flag,
  FEED_CRON: z
    .string()
    .min(1)
    .default('0 6 * * *')
    .refine((v) => validateCronExpression(v).valid, {
      message: 'FEED_CRON is not a valid cron expression',
    }),
  OPENAI_API_KEY: optionalString,
  OPENAI_MODEL: z.string().min(1).default('gpt-5.4-mini'),
  OPENAI_MAX_TOKENS: z.coerce.number().int().min(1).default(4096),
  EMBEDDING_MODEL: z.string().min(1).default('Xenova/bge-small-en-v1.5'),
  YOUTUBE_API_KEY: optionalString,
  CHAT_RATE_LIMIT: z.coerce.number().int().positive().default(5),
  CHAT_RATE_WINDOW_SEC: z.coerce.number().int().positive().default(60),
});

export type AppConfig = z.infer<typeof configSchema>;

/** Drops empty values (`KEY=` in .env) so defaults and optionals apply. */
export function validateConfig(raw: Record<string, unknown>): AppConfig {
  const cleaned = Object.fromEntries(
    Object.entries(raw).filter(([, v]) => v !== '' && v !== undefined),
  );
  return configSchema.parse(cleaned);
}
