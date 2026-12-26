import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeIssueWithSeer,
  issueExplainArguments,
  issueListArguments,
  listIssuesForProject,
  listSeerRepositoryStatus,
  seerRepositoryArguments,
} from '../dashboard/seer.mjs';

test('Seer issue listing is fixed to known projects and requests only allowlisted metadata', () => {
  const args = issueListArguments('humanlayer');

  assert.deepEqual(args.slice(0, 3), ['issue', 'list', 'org-e1/humanlayer']);
  assert.ok(args.includes('is:unresolved'));
  assert.ok(args.includes('id,shortId,status,level,priority,count,userCount,permalink'));
  assert.throws(() => issueListArguments('unknown-project'), /Unsupported Sentry project/);
});

test('issue listing strips titles and unapproved fields from CLI data', async () => {
  const result = await listIssuesForProject('humanlayer', async (args) => {
    assert.deepEqual(args, issueListArguments('humanlayer'));
    return JSON.stringify({
      data: [{
        id: '12345',
        shortId: 'HUMANLAYER-ABC',
        title: 'sensitive event text must not be forwarded',
        status: 'unresolved',
        level: 'error',
        priority: 'high',
        count: '7',
        userCount: 2,
        permalink: 'https://org-e1.sentry.io/issues/12345/',
        request: { body: 'not allowed' },
      }],
    });
  });

  assert.deepEqual(result, {
    slug: 'humanlayer',
    name: 'HumanLayer',
    state: 'observed',
    issues: [{
      id: '12345',
      shortId: 'HUMANLAYER-ABC',
      status: 'unresolved',
      level: 'error',
      priority: 'high',
      count: 7,
      userCount: 2,
      permalink: 'https://org-e1.sentry.io/issues/12345/',
    }],
  });
  assert.ok(!JSON.stringify(result).includes('sensitive event text'));
  assert.ok(!JSON.stringify(result).includes('not allowed'));
});

test('Seer analysis uses only root-cause explanation and validates issue identifiers', () => {
  const args = issueExplainArguments('pacemate', 'PACEMATE-42');
  const multiSegmentArgs = issueExplainArguments('docgrity-vscode', 'DOCGRITY-VSCODE-42');

  assert.deepEqual(args.slice(0, 3), ['issue', 'explain', 'org-e1/pacemate#PACEMATE-42']);
  assert.deepEqual(multiSegmentArgs.slice(0, 3), [
    'issue', 'explain', 'org-e1/docgrity-vscode#DOCGRITY-VSCODE-42',
  ]);
  assert.ok(!args.includes('plan'));
  assert.throws(() => issueExplainArguments('pacemate', 'bad issue'), /Invalid Sentry issue identifier/);
});

test('Seer analysis returns bounded root-cause text without persisting it', async () => {
  const result = await analyzeIssueWithSeer('project-haven', 'HAVEN-2', async (args, options) => {
    assert.deepEqual(args, issueExplainArguments('project-haven', 'HAVEN-2'));
    assert.equal(options.timeoutMs, 180_000);
    return JSON.stringify({
      rootCauses: [{ description: 'Synthetic root cause for test only.' }],
      event: { request: { body: 'must not be returned' } },
    });
  });

  assert.equal(result.project, 'project-haven');
  assert.equal(result.issue, 'HAVEN-2');
  assert.match(result.analysisText, /Synthetic root cause for test only/);
  assert.ok(!result.analysisText.includes('must not be returned'));
  assert.ok(Number.isFinite(Date.parse(result.analyzedAt)));
});

test('Seer repository status exposes only configured versus missing state', async () => {
  assert.deepEqual(seerRepositoryArguments('docgrity-vscode'), [
    'api', 'projects/org-e1/docgrity-vscode/seer/repos/', '--json',
  ]);
  const missing = await listSeerRepositoryStatus('docgrity-vscode', async () => JSON.stringify({ body: [] }));
  const configured = await listSeerRepositoryStatus('humanlayer', async () => JSON.stringify({ body: [{ name: 'private/repo' }] }));

  assert.deepEqual(missing, { slug: 'docgrity-vscode', state: 'missing' });
  assert.deepEqual(configured, { slug: 'humanlayer', state: 'configured' });
});
