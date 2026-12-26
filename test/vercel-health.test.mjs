import test from 'node:test';
import assert from 'node:assert/strict';
import { GET } from '../api/health.mjs';

test('health endpoint reports readiness without exposing configuration', async () => {
  const response = await GET(new Request('https://lab.example/api/health'));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    source: 'Vercel Sentry aggregate API',
    seerIssueAnalysis: false,
  });
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});

test('health endpoint only accepts GET', async () => {
  const response = await GET(new Request('https://lab.example/api/health', { method: 'POST' }));

  assert.equal(response.status, 405);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});