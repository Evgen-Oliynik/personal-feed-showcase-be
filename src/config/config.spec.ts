import { validateConfig } from './config.js';

describe('validateConfig', () => {
  it('applies defaults', () => {
    expect(validateConfig({})).toEqual({
      PORT: 4000,
      FRONTEND_ORIGIN: 'http://localhost:3000',
      DATABASE_PATH: './data/feed.db',
      FAKE_EXTERNALS: false,
      FEED_CRON: '0 6 * * *',
      OPENAI_MODEL: 'gpt-5.4-mini',
      OPENAI_MAX_TOKENS: 4096,
      EMBEDDING_MODEL: 'Xenova/bge-small-en-v1.5',
      CHAT_RATE_LIMIT: 5,
      CHAT_RATE_WINDOW_SEC: 60,
    });
  });

  it('parses values', () => {
    const c = validateConfig({
      PORT: '5000',
      FAKE_EXTERNALS: '1',
      YOUTUBE_API_KEY: 'k',
    });
    expect(c.PORT).toBe(5000);
    expect(c.FAKE_EXTERNALS).toBe(true);
    expect(c.YOUTUBE_API_KEY).toBe('k');
    expect(c.EMBEDDING_MODEL).toBe('Xenova/bge-small-en-v1.5');
  });

  it('accepts a valid FEED_CRON', () => {
    expect(validateConfig({ FEED_CRON: '*/5 * * * *' }).FEED_CRON).toBe(
      '*/5 * * * *',
    );
  });

  it('rejects a malformed FEED_CRON', () => {
    expect(() => validateConfig({ FEED_CRON: 'abc' })).toThrow(
      /FEED_CRON is not a valid cron expression/,
    );
  });

  it('parses the chat rate limit and window', () => {
    const c = validateConfig({
      CHAT_RATE_LIMIT: '10',
      CHAT_RATE_WINDOW_SEC: '30',
    });
    expect(c.CHAT_RATE_LIMIT).toBe(10);
    expect(c.CHAT_RATE_WINDOW_SEC).toBe(30);
  });

  it('rejects a chat rate limit or window that is not a positive integer', () => {
    for (const v of ['0', '-1', '1.5', 'abc']) {
      expect(() => validateConfig({ CHAT_RATE_LIMIT: v })).toThrow();
      expect(() => validateConfig({ CHAT_RATE_WINDOW_SEC: v })).toThrow();
    }
  });

  it('rejects invalid values', () => {
    expect(() => validateConfig({ PORT: 'abc' })).toThrow();
    expect(() => validateConfig({ FAKE_EXTERNALS: 'maybe' })).toThrow();
  });
});
