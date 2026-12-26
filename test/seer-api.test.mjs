import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSeerAnalyzeHandler,
  createSeerIssuesHandler,
  createSeerStatusHandler,
  isPublicSeerConfigured,
  isValidAccessKey,
} from '../dashboard/seer-api.mjs';

const token = 'server-only-sentry-user-token';
const accessKey = 'a'.repeat(64);
const baseUrl = 'https://lab.example';

test('public Seer configuration requires both a user token and a strong key', () => {
  assert.equal(isValidAccessKey(accessKey), true);
  assert.equal(isValidAccessKey('short'), false);
  assert.equal(isValidAccessKey(`${'a'.repeat(31)} `), false);
  assert.equal(isPublicSeerConfigured({ token, accessKey }), true);
  assert.equal(isPublicSeerConfigured({ token, accessKey: 'short' }), false);
  assert.equal(isPublicSeerConfigured({ token: '   ', accessKey }), false);
  assert.equal(isPublicSeerConfigured({ accessKey }), false);
});

function makeRequest(path, {
  method = 'GET',
  key = accessKey,
  body,
  origin = baseUrl,
  contentType = 'application/json',
} = {}) {
  const headers = {};
  if (key !== null) headers.Authorization = `Bearer ${key}`;
  if (origin) headers.Origin = origin;
  if (body !== undefined) headers['Content-Type'] = contentType;
  return new Request(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function issueDetail({ id = '91001', shortId = 'HUMANLAYER-ABC', project = 'humanlayer', status = 'unresolved' } = {}) {
  return {
    id,
    shortId,
    status,
    level: 'error',
    priority: 'high',
    count: '4',
    userCount: 2,
    permalink: `https://org-e1.sentry.io/issues/${id}/`,
    title: 'private issue title must not be returned',
    metadata: { message: 'private event data must not be returned' },
    project: { slug: project },
  };
}

test('public Seer routes require both server credentials and a valid access key', async () => {
  let calls = 0;
  const handler = createSeerIssuesHandler({
    token,
    accessKey: 'too-short',
    fetchImpl: async () => {
      calls += 1;
      return Response.json([]);
    },
  });

  const response = await handler(makeRequest('/api/seer/issues'));
  assert.equal(response.status, 503);
  assert.equal(calls, 0);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.doesNotMatch(await response.text(), /too-short|server-only/);
});

test('public Seer rejects wrong keys and cross-origin requests before contacting Sentry', async () => {
  let calls = 0;
  const handler = createSeerIssuesHandler({
    token,
    accessKey,
    fetchImpl: async () => {
      calls += 1;
      return Response.json([]);
    },
  });

  assert.equal((await handler(makeRequest('/api/seer/issues', { key: 'b'.repeat(64) }))).status, 401);
  assert.equal((await handler(makeRequest('/api/seer/issues', { origin: 'https://attacker.example' }))).status, 403);
  assert.equal((await handler(makeRequest('/api/seer/issues', { method: 'POST' }))).status, 405);
  assert.equal(calls, 0);
});

test('public issue listing fixes project scopes and returns only normalized metadata', async () => {
  const calls = [];
  const handler = createSeerIssuesHandler({
    token,
    accessKey,
    fetchImpl: async (url, options) => {
      const parsed = new URL(url);
      calls.push({ url: parsed, options });
      if (parsed.pathname.endsWith('/seer/repos/')) {
        return Response.json(parsed.pathname.includes('/humanlayer/') ? [{ name: 'private/repo' }] : []);
      }
      const project = parsed.searchParams.get('project');
      return Response.json(project === 'humanlayer' ? [issueDetail()] : []);
    },
  });

  const response = await handler(makeRequest('/api/seer/issues'));
  const body = await response.json();
  const serialized = JSON.stringify(body);
  const projects = body.projects.map(({ slug, issueState, issues, seerRepositories }) => ({
    slug,
    issueState,
    issueCount: issues.length,
    seerRepositories,
  }));

  assert.equal(response.status, 200);
  assert.equal(calls.length, 8);
  assert.ok(calls.every(({ url }) => url.origin === 'https://de.sentry.io'));
  assert.ok(calls.every(({ options }) => options.headers.Authorization === `Bearer ${token}`));
  assert.ok(calls.filter(({ url }) => url.pathname.endsWith('/issues/')).every(({ url }) =>
    ['humanlayer', 'docgrity-vscode', 'project-haven', 'pacemate'].includes(url.searchParams.get('project')) &&
    url.searchParams.get('query') === 'is:unresolved' &&
    url.searchParams.get('limit') === '10' &&
    JSON.stringify(url.searchParams.getAll('collapse')) === JSON.stringify(['stats'])));
  assert.deepEqual(projects, [
    { slug: 'humanlayer', issueState: 'observed', issueCount: 1, seerRepositories: 'configured' },
    { slug: 'docgrity-vscode', issueState: 'observed', issueCount: 0, seerRepositories: 'missing' },
    { slug: 'project-haven', issueState: 'observed', issueCount: 0, seerRepositories: 'missing' },
    { slug: 'pacemate', issueState: 'observed', issueCount: 0, seerRepositories: 'missing' },
  ]);
  assert.ok(!serialized.includes('private issue title'));
  assert.ok(!serialized.includes('private event data'));
  assert.ok(!serialized.includes('private/repo'));
  assert.ok(!serialized.includes(token));
  assert.ok(!serialized.includes(accessKey));
  assert.equal(body.projects[0].issues[0].shortId, 'HUMANLAYER-ABC');
  assert.equal(body.projects[0].issues[0].priority, 'high');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});

test('analysis verifies issue identity and unresolved status before root-cause-only start', async () => {
  const calls = [];
  const handler = createSeerAnalyzeHandler({
    token,
    accessKey,
    fetchImpl: async (url, options) => {
      const parsed = new URL(url);
      calls.push({ url: parsed, options });
      if (parsed.pathname.endsWith('/issues/91002/')) return Response.json(issueDetail({ id: '91002', shortId: 'HUMANLAYER-XYZ' }));
      if (parsed.pathname.endsWith('/autofix/') && options.method === 'POST') {
        return Response.json({ run_id: 456, sentry_run_id: 'private-run-id', feature_id: 'autofix' }, { status: 202 });
      }
      if (parsed.pathname.endsWith('/autofix/')) return Response.json({ error: 'no existing state' }, { status: 404 });
      throw new Error('unexpected Sentry request');
    },
  });

  const response = await handler(makeRequest('/api/seer/analyze', {
    method: 'POST',
    body: { project: 'humanlayer', issueId: '91002', issue: 'HUMANLAYER-XYZ' },
  }));
  const body = await response.json();
  const post = calls.find(({ options }) => options.method === 'POST');

  assert.equal(response.status, 202);
  assert.equal(body.status, 'running');
  assert.equal(body.issue, 'HUMANLAYER-XYZ');
  assert.match(body.analysisText, /starting root-cause analysis/);
  assert.equal(calls.length, 3);
  assert.equal(post.options.headers.Authorization, `Bearer ${token}`);
  assert.deepEqual(JSON.parse(post.options.body), {
    step: 'root_cause',
    stopping_point: 'root_cause',
    referrer: 'api.ai_observability_lab',
  });
  assert.ok(!JSON.stringify(body).includes(token));
  assert.ok(!JSON.stringify(body).includes(accessKey));
  assert.ok(!JSON.stringify(body).includes('private-run-id'));
});

test('analysis returns an existing active Seer run instead of starting another', async () => {
  const calls = [];
  const handler = createSeerAnalyzeHandler({
    token,
    accessKey,
    fetchImpl: async (url, options) => {
      const parsed = new URL(url);
      calls.push({ url: parsed, options });
      if (parsed.pathname.endsWith('/issues/91006/')) {
        return Response.json(issueDetail({ id: '91006', shortId: 'HUMANLAYER-RUNNING' }));
      }
      if (parsed.pathname.endsWith('/autofix/')) {
        return Response.json({ autofix: { status: 'PROCESSING', steps: [] } });
      }
      throw new Error('unexpected Sentry request');
    },
  });

  const response = await handler(makeRequest('/api/seer/analyze', {
    method: 'POST',
    body: { project: 'humanlayer', issueId: '91006', issue: 'HUMANLAYER-RUNNING' },
  }));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.status, 'running');
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ options }) => options.method !== 'POST'));
});

test('concurrent analysis requests are serialized per issue in one function instance', async () => {
  let releaseStateCheck;
  let markStateCheckStarted;
  const stateCheckStarted = new Promise((resolve) => { markStateCheckStarted = resolve; });
  const stateCheckGate = new Promise((resolve) => { releaseStateCheck = resolve; });
  let stateChecks = 0;
  let postCalls = 0;
  const handler = createSeerAnalyzeHandler({
    token,
    accessKey,
    fetchImpl: async (url, options) => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith('/issues/91007/')) {
        return Response.json(issueDetail({ id: '91007', shortId: 'HUMANLAYER-RACE' }));
      }
      if (parsed.pathname.endsWith('/autofix/') && options.method === 'POST') {
        postCalls += 1;
        return Response.json({ sentry_run_id: 'accepted' }, { status: 202 });
      }
      if (parsed.pathname.endsWith('/autofix/')) {
        stateChecks += 1;
        markStateCheckStarted();
        await stateCheckGate;
        return Response.json({ error: 'no existing state' }, { status: 404 });
      }
      throw new Error('unexpected Sentry request');
    },
  });
  const makeAnalysisRequest = () => makeRequest('/api/seer/analyze', {
    method: 'POST',
    body: { project: 'humanlayer', issueId: '91007', issue: 'HUMANLAYER-RACE' },
  });

  const firstRequest = handler(makeAnalysisRequest());
  await stateCheckStarted;
  const secondResponse = await handler(makeAnalysisRequest());
  releaseStateCheck();
  const firstResponse = await firstRequest;

  assert.equal(firstResponse.status, 202);
  assert.equal(secondResponse.status, 409);
  assert.equal(stateChecks, 1);
  assert.equal(postCalls, 1);
});

test('analysis rejects wrong-project and resolved issues without starting Seer', async () => {
  let postCalls = 0;
  const handler = createSeerAnalyzeHandler({
    token,
    accessKey,
    fetchImpl: async (url, options) => {
      if (options.method === 'POST') postCalls += 1;
      const parsed = new URL(url);
      if (parsed.pathname.endsWith('/issues/91003/')) {
        return Response.json(issueDetail({ id: '91003', shortId: 'HUMANLAYER-XYZ', project: 'pacemate' }));
      }
      if (parsed.pathname.endsWith('/issues/91004/')) {
        return Response.json(issueDetail({ id: '91004', shortId: 'HUMANLAYER-XYZ', status: 'resolved' }));
      }
      return Response.json({ error: 'not expected' }, { status: 404 });
    },
  });

  const mismatch = await handler(makeRequest('/api/seer/analyze', {
    method: 'POST',
    body: { project: 'humanlayer', issueId: '91003', issue: 'HUMANLAYER-XYZ' },
  }));
  const resolved = await handler(makeRequest('/api/seer/analyze', {
    method: 'POST',
    body: { project: 'humanlayer', issueId: '91004', issue: 'HUMANLAYER-XYZ' },
  }));

  assert.equal(mismatch.status, 404);
  assert.equal(resolved.status, 409);
  assert.equal(postCalls, 0);
});

test('analysis validates content type and rejects oversized or unexpected bodies', async () => {
  const handler = createSeerAnalyzeHandler({
    token,
    accessKey,
    fetchImpl: async () => {
      throw new Error('Sentry must not be called for invalid bodies');
    },
  });

  const wrongContentType = await handler(makeRequest('/api/seer/analyze', {
    method: 'POST', body: {}, contentType: 'text/plain',
  }));
  const extraField = await handler(makeRequest('/api/seer/analyze', {
    method: 'POST', body: { project: 'humanlayer', issueId: '1', issue: 'HUMANLAYER-1', action: 'open_pr' },
  }));
  const oversized = await handler(new Request(`${baseUrl}/api/seer/analyze`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessKey}`, Origin: baseUrl, 'Content-Type': 'application/json' },
    body: `{"pad":"${'x'.repeat(5000)}"}`,
  }));

  assert.equal(wrongContentType.status, 415);
  assert.equal(extraField.status, 400);
  assert.equal(oversized.status, 413);
});

test('status route returns only root-cause text from an existing Seer run', async () => {
  const calls = [];
  const handler = createSeerStatusHandler({
    token,
    accessKey,
    fetchImpl: async (url) => {
      const parsed = new URL(url);
      calls.push(parsed);
      if (parsed.pathname.endsWith('/issues/91005/')) {
        return Response.json(issueDetail({ id: '91005', shortId: 'HUMANLAYER-STATUS' }));
      }
      if (parsed.pathname.endsWith('/autofix/')) {
        return Response.json({
          autofix: {
            status: 'COMPLETED',
            steps: [
              { key: 'root_cause_analysis', status: 'COMPLETED', causes: [{ description: 'Safe root-cause summary.' }] },
              { key: 'code_changes', status: 'COMPLETED', output: 'private patch content' },
            ],
          },
        });
      }
      throw new Error('unexpected Sentry request');
    },
  });

  const response = await handler(makeRequest('/api/seer/status?project=humanlayer&issueId=91005&issue=HUMANLAYER-STATUS'));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.status, 'completed');
  assert.match(body.analysisText, /Safe root-cause summary/);
  assert.ok(!JSON.stringify(body).includes('private patch content'));
  assert.ok(calls.every((url) => url.origin === 'https://de.sentry.io'));
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});
