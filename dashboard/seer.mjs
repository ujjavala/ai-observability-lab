import { PROJECTS } from './data.mjs';

const ORGANIZATION = 'org-e1';
const MAX_ISSUES_PER_PROJECT = 10;
const MAX_ANALYSIS_CHARS = 24_000;
const ISSUE_ID_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+)+$/i;
const NUMERIC_ID_PATTERN = /^\d{1,24}$/;
const SAFE_STATUSES = new Set(['unresolved', 'resolved', 'ignored', 'archived']);
const SAFE_LEVELS = new Set(['fatal', 'error', 'warning', 'info', 'debug']);
const SAFE_PRIORITIES = new Set(['high', 'normal', 'low']);
const ALLOWED_SENTRY_HOSTS = new Set(['org-e1.sentry.io', 'sentry.io']);
const ISSUE_FIELDS = 'id,shortId,status,level,priority,count,userCount,permalink';

export const SEER_PROJECTS = Object.freeze(
  PROJECTS.map(({ slug, name }) => Object.freeze({ slug, name })),
);

function findProject(slug) {
  return SEER_PROJECTS.find((project) => project.slug === slug);
}

function requireProject(slug) {
  const project = findProject(slug);
  if (!project) throw new Error('Unsupported Sentry project');
  return project;
}

function normalizeCount(value) {
  const count = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function safePermalink(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ALLOWED_SENTRY_HOSTS.has(url.hostname)
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function normalizeIssue(issue) {
  if (!issue || typeof issue !== 'object') return null;
  const id = String(issue.id ?? '');
  const shortId = String(issue.shortId ?? '');
  if (!NUMERIC_ID_PATTERN.test(id) || shortId.length > 128 || !ISSUE_ID_PATTERN.test(shortId)) return null;

  const status = SAFE_STATUSES.has(issue.status) ? issue.status : 'unknown';
  const level = SAFE_LEVELS.has(issue.level) ? issue.level : 'unknown';
  const priority = SAFE_PRIORITIES.has(issue.priority) ? issue.priority : 'unknown';
  const userCount = normalizeCount(issue.userCount);

  return {
    id,
    shortId,
    status,
    level,
    priority,
    count: normalizeCount(issue.count),
    userCount,
    permalink: safePermalink(issue.permalink),
  };
}

export function issueListArguments(projectSlug) {
  const project = requireProject(projectSlug);
  return [
    'issue', 'list', `${ORGANIZATION}/${project.slug}`,
    '--query', 'is:unresolved',
    '--limit', String(MAX_ISSUES_PER_PROJECT),
    '--sort', 'recommended',
    '--fresh', '--json', '--fields', ISSUE_FIELDS,
  ];
}

export function issueExplainArguments(projectSlug, shortId) {
  const project = requireProject(projectSlug);
  if (typeof shortId !== 'string' || shortId.length > 128 || !ISSUE_ID_PATTERN.test(shortId)) {
    throw new Error('Invalid Sentry issue identifier');
  }
  return [
    'issue', 'explain', `${ORGANIZATION}/${project.slug}#${shortId}`,
    '--json', '--fields', 'issue,org,issueId,rootCauses',
  ];
}

export function seerRepositoryArguments(projectSlug) {
  const project = requireProject(projectSlug);
  return ['api', `projects/${ORGANIZATION}/${project.slug}/seer/repos/`, '--json'];
}

function parseCliJson(output) {
  if (typeof output !== 'string') throw new Error('Sentry CLI returned no JSON output');
  return JSON.parse(output);
}

export async function listIssuesForProject(projectSlug, execute) {
  const project = requireProject(projectSlug);
  const output = await execute(issueListArguments(projectSlug), { timeoutMs: 25_000, maxBuffer: 128 * 1024 });
  const payload = parseCliJson(output);
  const issues = Array.isArray(payload?.data)
    ? payload.data.map(normalizeIssue).filter(Boolean).slice(0, MAX_ISSUES_PER_PROJECT)
    : [];
  return { slug: project.slug, name: project.name, state: 'observed', issues };
}

export async function listSeerRepositoryStatus(projectSlug, execute) {
  const project = requireProject(projectSlug);
  const output = await execute(seerRepositoryArguments(projectSlug), { timeoutMs: 25_000, maxBuffer: 128 * 1024 });
  const payload = parseCliJson(output);
  const repositories = Array.isArray(payload?.body)
    ? payload.body
    : Array.isArray(payload?.data)
      ? payload.data
      : null;

  return {
    slug: project.slug,
    state: repositories === null ? 'unavailable' : repositories.length > 0 ? 'configured' : 'missing',
  };
}

export async function analyzeIssueWithSeer(projectSlug, shortId, execute) {
  const project = requireProject(projectSlug);
  const output = await execute(issueExplainArguments(projectSlug, shortId), {
    timeoutMs: 180_000,
    maxBuffer: 256 * 1024,
  });
  const payload = parseCliJson(output);
  const causes = Array.isArray(payload?.rootCauses) ? payload.rootCauses.slice(0, 8) : [];
  const serialized = causes.length ? JSON.stringify(causes, null, 2) : 'Seer returned no root-cause details.';
  const analysisText = serialized.length > MAX_ANALYSIS_CHARS
    ? `${serialized.slice(0, MAX_ANALYSIS_CHARS)}\n… [analysis truncated]`
    : serialized;

  return {
    project: project.slug,
    issue: shortId,
    analysisText,
    analyzedAt: new Date().toISOString(),
  };
}
