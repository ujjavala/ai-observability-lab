import test from 'node:test';
import assert from 'node:assert/strict';
import { createMetricsHandler } from '../api/metrics.mjs';

const request = (period = '7d', method = 'GET', refresh = false) => new Request(
  `https://lab.example/api/metrics?period=${period}${refresh ? '&refresh=1' : ''}`,
  { method },
);

function aggregateResponse(dataset) {
  const row = dataset === 'spans'
    ? { 'count()': 1, 'p95(span.duration)': 12 }
    : { 'sum(value,aobs.ai.requests,counter,none)': 1 };
  return new Response(JSON.stringify({ data: [row] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('rejects non-GET requests before contacting Sentry', async () => {
  let calls = 0;
  const handler = createMetricsHandler({
    token: 'test-token',
    fetchImpl: async () => {
      calls += 1;
      return aggregateResponse('spans');
    },
  });
  const response = await handler(request('7d', 'POST'));

  assert.equal(response.status, 405);
  assert.equal(calls, 0);
});

test('returns a clear setup error when the server-only token is missing', async () => {
  let calls = 0;
  const handler = createMetricsHandler({
    fetchImpl: async () => {
      calls += 1;
      return aggregateResponse('spans');
    },
  });
  const response = await handler(request());

  assert.equal(response.status, 503);
  assert.equal(calls, 0);
  assert.match((await response.json()).error, /not configured/);
});

test('uses fixed project scopes, aggregate fields, and a bearer token without returning it', async () => {
  const calls = [];
  const handler = createMetricsHandler({
    token: 'test-only-secret',
    fetchImpl: async (url, options) => {
      calls.push({ url: new URL(url), options });
      return aggregateResponse(new URL(url).searchParams.get('dataset'));
    },
  });
  const response = await handler(request());
  const body = await response.json();
  const responseText = JSON.stringify(body);

  assert.equal(response.status, 200);
  assert.equal(body.projects.length, 4);
  assert.equal(calls.length, 12);
  assert.ok(calls.every(({ url }) => url.origin === 'https://de.sentry.io'));
  assert.ok(calls.every(({ url }) => url.pathname === '/api/0/organizations/org-e1/events/'));
  assert.ok(calls.every(({ url }) => ['humanlayer', 'docgrity-vscode', 'project-haven', 'pacemate'].includes(url.searchParams.get('project'))));
  assert.ok(calls.every(({ url }) => url.searchParams.get('statsPeriod') === '7d'));
  assert.ok(calls.every(({ options }) => options.headers.Authorization === 'Bearer test-only-secret'));
  assert.ok(calls.some(({ url }) => url.searchParams.get('dataset') === 'tracemetrics'));
  assert.ok(calls.some(({ url }) => url.searchParams.get('dataset') === 'spans'));
  assert.ok(calls.every(({ url }) => url.searchParams.getAll('field').length > 0));
  assert.ok(calls.some(({ url }) => url.searchParams.getAll('field').includes('tags[humanlayer.retry.attempt,number]')));
  assert.ok(calls.some(({ url }) => url.searchParams.getAll('field').includes('tags[pacemate.provider.attempt,number]')));
  assert.ok(calls.some(({ url }) => url.searchParams.get('query')?.includes('haven.prediction.fallback,boolean]:true')));
  assert.ok(!responseText.includes('test-only-secret'));
  assert.match(response.headers.get('Cache-Control'), /s-maxage=15/);
});

test('reuses the short-lived aggregate response for the same period', async () => {
  let calls = 0;
  const handler = createMetricsHandler({
    token: 'test-token',
    fetchImpl: async (url) => {
      calls += 1;
      return aggregateResponse(new URL(url).searchParams.get('dataset'));
    },
  });

  await handler(request('30d'));
  const firstCallCount = calls;
  const response = await handler(request('30d'));

  assert.equal(response.status, 200);
  assert.equal(calls, firstCallCount);
});

test('refresh bypasses the function cache and returns a no-store response', async () => {
  let calls = 0;
  const handler = createMetricsHandler({
    token: 'test-token',
    fetchImpl: async (url) => {
      calls += 1;
      return aggregateResponse(new URL(url).searchParams.get('dataset'));
    },
  });

  await handler(request('1h'));
  const firstCallCount = calls;
  const response = await handler(request('1h', 'GET', true));

  assert.equal(response.status, 200);
  assert.equal(calls, firstCallCount * 2);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});
