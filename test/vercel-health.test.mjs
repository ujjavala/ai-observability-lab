import test from 'node:test';
import assert from 'node:assert/strict';
import { createHealthHandler, GET } from '../api/health.mjs';

test('health endpoint reports readiness without exposing configuration', async () => {
  const response = await createHealthHandler({ seerConfigured: false })(
    new Request('https://lab.example/api/health'),
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    source: 'Vercel Sentry aggregate API',
    seerIssueAnalysis: false,
    seerAccessRequired: true,
  });
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});

test('health reports configured public Seer without exposing credentials', async () => {
  const handler = createHealthHandler({ seerConfigured: true });
  const response = await handler(new Request('https://lab.example/api/health'));
  const body = await response.text();

  assert.deepEqual(JSON.parse(body), {
    ok: true,
    source: 'Vercel Sentry aggregate API',
    seerIssueAnalysis: true,
    seerAccessRequired: true,
  });
  assert.ok(!body.includes('SENTRY_SEER_USER_TOKEN'));
  assert.ok(!body.includes('SEER_ACCESS_KEY'));
});

test('health endpoint only accepts GET', async () => {
  const response = await GET(new Request('https://lab.example/api/health', { method: 'POST' }));

  assert.equal(response.status, 405);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});