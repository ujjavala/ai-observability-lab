import test from 'node:test';
import assert from 'node:assert/strict';
import { PROJECTS, queryProject } from '../dashboard/data.mjs';

const humanlayer = PROJECTS.find((project) => project.slug === 'humanlayer');
const docgrity = PROJECTS.find((project) => project.slug === 'docgrity-vscode');
const haven = PROJECTS.find((project) => project.slug === 'project-haven');

function metricRow(overrides = {}) {
  return {
    'sum(value,aobs.ai.requests,counter,none)': null,
    'count_if(`app:humanlayer`,value,aobs.ai.request.duration,distribution,millisecond)': 0,
    'p95(value,aobs.ai.request.duration,distribution,millisecond)': null,
    'sum(value,aobs.operations,counter,none)': null,
    'count_if(`app:humanlayer`,value,aobs.operation.duration,distribution,millisecond)': 0,
    'p95(value,aobs.operation.duration,distribution,millisecond)': null,
    'sum(value,aobs.ai.tokens,counter,none)': null,
    'sum(value,aobs.ai.retries,counter,none)': null,
    'sum(value,aobs.fallbacks,counter,none)': null,
    ...overrides,
  };
}

test('HumanLayer span evidence remains live when its whole-agent metric series is absent', async () => {
  const plans = [];
  const result = await queryProject(humanlayer, '24h', async (plan) => {
    plans.push(plan);
    if (plan.dataset === 'tracemetrics') return [metricRow()];
    return [
      {
        'gen_ai.operation.type': 'agent',
        'gen_ai.agent.name': 'security',
        'humanlayer.agent.decision': 'abstain',
        'span.status': 'ok',
        'count()': 100,
        'p95(span.duration)': 65000,
      },
      {
        'gen_ai.operation.type': 'ai_client',
        'gen_ai.request.model': 'gemma2:2b',
        'span.status': 'ok',
        'count()': 100,
        'p95(span.duration)': 64000,
        'sum(gen_ai.usage.input_tokens)': 108542,
        'sum(gen_ai.usage.output_tokens)': 101227,
      },
      {
        'gen_ai.operation.type': 'tool',
        'gen_ai.tool.name': 'retrieve_security_policy',
        'span.status': 'ok',
        'count()': 100,
        'p95(span.duration)': 0.04,
      },
    ];
  });

  assert.equal(result.status, 'live');
  assert.equal(result.metricStatus, 'no-data');
  assert.equal(result.metrics.operations, null);
  assert.equal(result.spanEvidence.status, 'observed');
  assert.deepEqual(result.spanEvidence.signals.map(({ label, value }) => [label, value]), [
    ['Agent invocations', 100],
    ['Provider model-call spans', 100],
    ['Tool invocations', 100],
    ['Provider-reported input tokens', 108542],
    ['Provider-reported output tokens', 101227],
  ]);
  assert.ok(result.spanEvidence.breakdown.some((row) => row.label === 'abstain'));
  assert.ok(plans.every((plan) => !plan.query.includes('sentry.environment:')));
});

test('Docgrity sums recorded scan attributes and span count without inventing token usage', async () => {
  const result = await queryProject(docgrity, '24h', async ({ dataset }) => (
    dataset === 'tracemetrics'
      ? []
      : [{
          'count()': 100,
          'p95(span.duration)': 123,
          'sum(tags[docgrity.scan.finding_count,number])': 200,
          'sum(tags[docgrity.scan.document_count,number])': 400,
          'sum(tags[docgrity.scan.pair_count,number])': 500,
        }]
  ));

  assert.equal(result.status, 'live');
  assert.equal(result.metricStatus, 'no-data');
  assert.deepEqual(result.spanEvidence.signals.map(({ label, value }) => [label, value]), [
    ['Scan spans', 100],
    ['Findings surfaced', 200],
    ['Documents scanned', 400],
    ['Candidate pairs evaluated', 500],
    ['Scan p95 duration', 123],
  ]);
  assert.equal(result.metrics.reportedTokens, null);
});

test('Haven preserves every operation metric row and keeps span stages separate', async () => {
  const result = await queryProject(haven, '24h', async ({ dataset, fields }) => {
    if (dataset === 'spans') {
      return [
        { 'span.op': 'haven.prediction', 'count()': 100, 'p95(span.duration)': 41.2 },
        { 'span.op': 'haven.ffdi', 'count()': 100, 'p95(span.duration)': 0.58 },
        { 'span.op': 'haven.ml.inference', 'count()': 100, 'p95(span.duration)': 6.2 },
      ];
    }
    assert.ok(fields.includes('operation'));
    return [
      { operation: 'fire_prediction', 'sum(value,aobs.operations,counter,none)': 100, 'count_if(`app:project-haven`,value,aobs.operation.duration,distribution,millisecond)': 100, 'p95(value,aobs.operation.duration,distribution,millisecond)': 41.1 },
      { operation: 'ffdi_calculation', 'sum(value,aobs.operations,counter,none)': 100, 'count_if(`app:project-haven`,value,aobs.operation.duration,distribution,millisecond)': 100, 'p95(value,aobs.operation.duration,distribution,millisecond)': 0.59 },
      { operation: 'xgboost_prediction', 'sum(value,aobs.operations,counter,none)': 100, 'count_if(`app:project-haven`,value,aobs.operation.duration,distribution,millisecond)': 100, 'p95(value,aobs.operation.duration,distribution,millisecond)': 6.1 },
    ];
  });

  assert.equal(result.status, 'live');
  assert.equal(result.metrics.operations, 300);
  assert.equal(result.operationBreakdown.length, 3);
  assert.deepEqual(result.operationBreakdown.map((row) => row.label), [
    'fire_prediction',
    'ffdi_calculation',
    'xgboost_prediction',
  ]);
  assert.equal(result.spanEvidence.breakdown.length, 3);
  assert.equal(result.metrics.aiRequests, null);
});

test('unexpected Sentry breakdown labels and statuses are replaced before returning aggregates', async () => {
  const result = await queryProject(haven, '24h', async ({ dataset }) => (
    dataset === 'spans'
      ? [{
          'span.op': 'tenant-42/private-operation',
          'span.status': 'customer@example.test',
          'count()': 1,
          'p95(span.duration)': 12,
        }]
      : [{
          operation: 'tenant-42/private-operation',
          'sum(value,aobs.operations,counter,none)': 1,
          'count_if(`app:project-haven`,value,aobs.operation.duration,distribution,millisecond)': 1,
          'p95(value,aobs.operation.duration,distribution,millisecond)': 12,
        }]
  ));

  const response = JSON.stringify(result);
  assert.equal(result.spanEvidence.breakdown[0].label, 'Other stage');
  assert.equal(result.spanEvidence.breakdown[0].status, 'unknown');
  assert.equal(result.operationBreakdown[0].label, 'Other');
  assert.ok(!response.includes('tenant-42'));
  assert.ok(!response.includes('customer@example.test'));
});

test('no rows are represented as no-data, never as numeric zero', async () => {
  const result = await queryProject(humanlayer, '1h', async () => []);
  assert.equal(result.status, 'no-data');
  assert.equal(result.metricStatus, 'no-data');
  assert.equal(result.metrics.aiRequests, null);
  assert.equal(result.spanEvidence.status, 'no-data');
});

test('a failed span query does not hide available custom metric data', async () => {
  const result = await queryProject(humanlayer, '24h', async ({ dataset }) => {
    if (dataset === 'spans') throw new Error('redacted test error');
    return [metricRow({ 'sum(value,aobs.ai.requests,counter,none)': 1 })];
  });

  assert.equal(result.status, 'partial');
  assert.equal(result.metricStatus, 'observed');
  assert.equal(result.metrics.aiRequests, 1);
  assert.equal(result.spanEvidence.status, 'unavailable');
  assert.equal(result.spanError, 'Span query unavailable; no value was substituted.');
});
