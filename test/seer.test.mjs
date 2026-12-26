import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSeerAnalysisStatusWithCli,
  issueBelongsToProject,
  issueListArguments,
  listIssuesForProject,
  listSeerRepositoryStatus,
  normalizeIssueList,
  normalizeSeerAnalysisState,
  seerStartArguments,
  seerRepositoryArguments,
  seerStatusArguments,
  startSeerAnalysisWithCli,
} from '../dashboard/seer.mjs';

test('Seer issue listing is fixed to known projects and requests only allowlisted metadata', () => {
  const args = issueListArguments('humanlayer');

  assert.deepEqual(args.slice(0, 3), ['issue', 'list', 'org-e1/humanlayer']);
  assert.ok(args.includes('is:unresolved'));
  assert.ok(args.includes('id,shortId,status,level,priority,count,userCount,permalink'));
  assert.throws(() => issueListArguments('unknown-project'), /Unsupported Sentry project/);
  assert.deepEqual(normalizeIssueList([{ id: '12345', shortId: 'HUMANLAYER-ABC', status: 'unresolved' }]), [{
    id: '12345',
    shortId: 'HUMANLAYER-ABC',
    status: 'unresolved',
    level: 'unknown',
    priority: 'unknown',
    count: null,
    userCount: null,
    permalink: null,
  }]);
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

test('Seer start explicitly stops at root cause and validates numeric issue IDs', () => {
  const args = seerStartArguments('pacemate', '12345');
  const data = JSON.parse(args[args.indexOf('--data') + 1]);

  assert.deepEqual(args.slice(0, 2), ['api', 'organizations/org-e1/issues/12345/autofix/']);
  assert.equal(args[args.indexOf('--method') + 1], 'POST');
  assert.equal(data.step, 'root_cause');
  assert.equal(data.stopping_point, 'root_cause');
  assert.ok(!JSON.stringify(data).includes('code_changes'));
  assert.deepEqual(seerStatusArguments('docgrity-vscode', '98765'), [
    'api', 'organizations/org-e1/issues/98765/autofix/', '--json',
  ]);
  assert.throws(() => seerStartArguments('unknown-project', '12345'), /Unsupported Sentry project/);
  assert.throws(() => seerStartArguments('pacemate', 'not-an-id'), /Invalid Sentry issue identifier/);
});

test('Seer start is asynchronous and returns no issue payload', async () => {
  const result = await startSeerAnalysisWithCli('project-haven', '42', async (args, options) => {
    assert.deepEqual(args, seerStartArguments('project-haven', '42'));
    assert.equal(options.timeoutMs, 25_000);
    return JSON.stringify({ sentry_run_id: 'test-run-id' });
  });

  assert.equal(result.project, 'project-haven');
  assert.equal(result.issueId, '42');
  assert.equal(result.status, 'running');
  assert.ok(!JSON.stringify(result).includes('test-run-id'));
});

test('Seer status returns only bounded root-cause descriptions and ignores code changes', async () => {
  const result = normalizeSeerAnalysisState({
    autofix: {
      status: 'COMPLETED',
      steps: [
        { key: 'root_cause_analysis', status: 'COMPLETED', causes: [
          { description: 'Synthetic root cause for test only.' },
          { description: 'Second safe cause.' },
        ] },
        { key: 'code_changes', status: 'COMPLETED', output: 'must not be returned' },
      ],
      codebases: { private: { file_changes: [{ diff: 'must not be returned' }] } },
    },
  }, 'project-haven', '42', 'HAVEN-2');

  assert.equal(result.status, 'completed');
  assert.equal(result.project, 'project-haven');
  assert.equal(result.issue, 'HAVEN-2');
  assert.match(result.analysisText, /Synthetic root cause for test only/);
  assert.match(result.analysisText, /Second safe cause/);
  assert.ok(!result.analysisText.includes('must not be returned'));
  assert.ok(!JSON.stringify(result).includes('private'));

  const processingStepResult = normalizeSeerAnalysisState({
    autofix: {
      status: 'COMPLETED',
      steps: [{
        key: 'root_cause_analysis_processing',
        status: 'COMPLETED',
        causes: [{ description: 'Cause retained on the processing step.' }],
      }],
    },
  }, 'project-haven', '42', 'HAVEN-2');
  assert.match(processingStepResult.analysisText, /Cause retained on the processing step/);

  const boundedResult = normalizeSeerAnalysisState({
    autofix: {
      status: 'COMPLETED',
      steps: [{
        key: 'root_cause_analysis',
        status: 'COMPLETED',
        causes: [{ description: 'x'.repeat(25_000) }],
      }],
    },
  }, 'project-haven', '42', 'HAVEN-2');
  assert.ok(boundedResult.analysisText.length <= 24_000 + '\n… [analysis truncated]'.length);
  assert.match(boundedResult.analysisText, /analysis truncated/);
});

test('Seer status polling uses only the autofix state endpoint', async () => {
  const result = await getSeerAnalysisStatusWithCli('pacemate', '777', 'PACEMATE-42', async (args, options) => {
    assert.deepEqual(args, seerStatusArguments('pacemate', '777'));
    assert.equal(options.timeoutMs, 25_000);
    return JSON.stringify({ autofix: { status: 'PROCESSING', steps: [] } });
  });
  assert.equal(result.status, 'running');
  assert.match(result.analysisText, /still analyzing/);
});

test('issue detail verification binds numeric ID and short ID to the allowlisted project', () => {
  const issue = { id: '12345', shortId: 'HUMANLAYER-ABC', project: { slug: 'humanlayer' } };
  assert.equal(issueBelongsToProject(issue, 'humanlayer', 'HUMANLAYER-ABC'), true);
  assert.equal(issueBelongsToProject(issue, 'pacemate', 'HUMANLAYER-ABC'), false);
  assert.equal(issueBelongsToProject(issue, 'humanlayer', 'HUMANLAYER-OTHER'), false);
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
