import { Test } from '@nestjs/testing';
import { Injectable, type INestApplication } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { ChatService } from './../src/ai/chat.service.js';

interface SseEvent {
  event: string;
  data: unknown;
}

function parseSse(text: string): SseEvent[] {
  return text
    .split('\n\n')
    .filter((block) => block.trim() !== '')
    .map((block) => {
      const lines = block.split('\n');
      const event = lines.find((l) => l.startsWith('event: '))!.slice(7);
      const data = lines.find((l) => l.startsWith('data: '))!.slice(6);
      return { event, data: JSON.parse(data) as unknown };
    });
}

describe('Chat (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('streams sources, deltas, then done with URLs from the topics’ feed', async () => {
    const http = app.getHttpServer();
    const feed = await request(http)
      .get('/feed/today')
      .query({ topics: 'react' })
      .expect(200);
    const urls = (feed.body.items as { url: string }[]).map((i) => i.url);

    const res = await request(http)
      .post('/chat')
      .send({ question: '  react  ', topics: ['react'] })
      .expect(200);
    expect(res.headers['content-type']).toContain('text/event-stream');

    const events = parseSse(res.text);
    const names = events.map((e) => e.event);
    expect(names[0]).toBe('sources');
    expect(names.at(-1)).toBe('done');
    expect(names.slice(1, -1).length).toBeGreaterThan(0);
    expect(names.slice(1, -1).every((n) => n === 'delta')).toBe(true);
    expect(names.filter((n) => n === 'sources')).toHaveLength(1);

    const sources = events[0]!.data as { url: string }[];
    expect(sources.length).toBeGreaterThan(0);
    expect(urls.length).toBeGreaterThan(0);
    for (const s of sources) expect(urls).toContain(s.url);
    for (const s of sources)
      expect(s.url).toMatch(/^https:\/\/example\.test\//);
    expect((events[1]!.data as { text: string }).text).toEqual(
      expect.any(String),
    );
  });

  it('streams the not-in-materials answer with empty sources when no topics are given', async () => {
    const res = await request(app.getHttpServer())
      .post('/chat')
      .send({ question: 'anything?' })
      .expect(200);
    const events = parseSse(res.text);
    expect(events.map((e) => e.event)).toEqual(['sources', 'delta', 'done']);
    expect(events[0]!.data).toEqual([]);
    expect((events[1]!.data as { text: string }).text).toContain(
      'not in the collected materials',
    );
  });

  it('accepts a conversation history and streams as usual', async () => {
    const res = await request(app.getHttpServer())
      .post('/chat')
      .send({
        question: 'tell me more',
        topics: ['react'],
        history: [
          { role: 'user', content: 'react' },
          { role: 'assistant', content: 'According to the materials [1].' },
        ],
      })
      .expect(200);
    const names = parseSse(res.text).map((e) => e.event);
    expect(names[0]).toBe('sources');
    expect(names.at(-1)).toBe('done');
  });

  it('400 on a history of 13 messages or an invalid message', async () => {
    const http = app.getHttpServer();
    const msg = { role: 'user', content: 'hi' };
    await request(http)
      .post('/chat')
      .send({ question: 'hi', history: Array.from({ length: 13 }, () => msg) })
      .expect(400);
    await request(http)
      .post('/chat')
      .send({ question: 'hi', history: [{ role: 'user', content: '' }] })
      .expect(400);
    await request(http)
      .post('/chat')
      .send({
        question: 'hi',
        history: [{ role: 'user', content: 'x'.repeat(4001) }],
      })
      .expect(400);
    await request(http)
      .post('/chat')
      .send({ question: 'hi', history: [{ role: 'system', content: 'x' }] })
      .expect(400);
  });

  it('400 on a blank or too long question', async () => {
    const http = app.getHttpServer();
    await request(http).post('/chat').send({ question: '   ' }).expect(400);
    await request(http).post('/chat').send({}).expect(400);
    await request(http)
      .post('/chat')
      .send({ question: 'x'.repeat(501) })
      .expect(400);
    await request(http)
      .post('/chat')
      .send({
        question: 'hi',
        topics: Array.from({ length: 11 }, (_, i) => `t${i}`),
      })
      .expect(400);
    await request(http)
      .post('/chat')
      .send({ question: 'hi', topics: ['!!!'] })
      .expect(400);
  });
});

describe('Chat mid-stream error (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const source = {
      n: 1,
      id: 1,
      title: 'A title',
      url: 'https://example.com/a',
      type: 'read' as const,
      source: 'devto',
    };
    async function* tokens(): AsyncGenerator<string> {
      yield 'partial';
      throw new Error('llm down');
    }
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ChatService)
      .useValue({
        answer: () => Promise.resolve({ sources: [source], tokens: tokens() }),
      })
      .compile();
    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('sends sources, one delta, then error and no done, and completes', async () => {
    const res = await request(app.getHttpServer())
      .post('/chat')
      .send({ question: 'anything?' })
      .expect(200);
    const events = parseSse(res.text);
    expect(events.map((e) => e.event)).toEqual(['sources', 'delta', 'error']);
    expect(events[1]!.data).toEqual({ text: 'partial' });
    const { message } = events[2]!.data as { message: unknown };
    expect(typeof message).toBe('string');
    expect((message as string).length).toBeGreaterThan(0);
  });
});

/** Test-only tracker: the `x-test-ip` header stands in for a second client IP. */
@Injectable()
class HeaderIpThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(
    req: Record<string, any>,
  ): Promise<string> {
    const ip = req.headers['x-test-ip'] as string | undefined;
    return ip ?? super.getTracker(req);
  }
}

/**
 * Builds the app with the env stubbed first. ConfigModule reads the env when
 * its module is first imported, so the app is imported afresh after the stub.
 */
async function appWithEnv(
  env: Record<string, string>,
  guard?: typeof ThrottlerGuard,
) {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.resetModules();
  const { AppModule: FreshAppModule } = await import('./../src/app.module.js');
  const { ChatService: FreshChatService } =
    await import('./../src/ai/chat.service.js');
  let builder = Test.createTestingModule({ imports: [FreshAppModule] });
  if (guard) builder = builder.overrideGuard(ThrottlerGuard).useClass(guard);
  const app = (await builder.compile()).createNestApplication<
    INestApplication<App>
  >();
  await app.init();
  return { app, chatService: app.get(FreshChatService) };
}

// The limit is 1, not the default 5: what matters is that it applies, not the count.
describe('Chat rate limit (e2e)', () => {
  let app: INestApplication<App>;
  let chatService: ChatService;

  beforeEach(async () => {
    ({ app, chatService } = await appWithEnv(
      { CHAT_RATE_LIMIT: '1' },
      HeaderIpThrottlerGuard,
    ));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await app.close();
  });

  const ask = (ip?: string) => {
    const req = request(app.getHttpServer()).post('/chat');
    if (ip) void req.set('x-test-ip', ip);
    return req.send({ question: 'anything?' });
  };

  it('lets the limit through, then answers with 429 and Retry-After without calling the LLM', async () => {
    await ask().expect(200);

    const answer = vi.spyOn(chatService, 'answer');
    const res = await ask().expect(429);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.body).toEqual({
      statusCode: 429,
      message: "You've reached request limit, try later",
    });
    const retryAfter = Number(res.headers['retry-after']);
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(answer).not.toHaveBeenCalled();
  });

  it('counts requests rejected with 400', async () => {
    const http = app.getHttpServer();
    await request(http).post('/chat').send({}).expect(400);
    await request(http).post('/chat').send({}).expect(429);
    await ask().expect(429);
  });

  it('does not limit another IP', async () => {
    await ask('10.0.0.1').expect(200);
    await ask('10.0.0.1').expect(429);
    await ask('10.0.0.2').expect(200);
    await ask().expect(200);
  });

  it('never limits GET /feed/today, /topics/suggestions or /health', async () => {
    const http = app.getHttpServer();
    await ask();
    await ask().expect(429);
    for (let i = 0; i < 2; i++) {
      await request(http)
        .get('/feed/today')
        .query({ topics: 'react' })
        .expect(200);
      await request(http).get('/topics/suggestions').expect(200);
      await request(http).get('/health').expect(200);
    }
  });
});

describe('Chat rate limit from config (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    ({ app } = await appWithEnv({
      CHAT_RATE_LIMIT: '1',
      CHAT_RATE_WINDOW_SEC: '30',
    }));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await app.close();
  });

  it('applies CHAT_RATE_WINDOW_SEC', async () => {
    const http = app.getHttpServer();
    const ask = () => request(http).post('/chat').send({ question: 'hi' });
    await ask().expect(200);
    const res = await ask().expect(429);
    expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(30);
  });
});
