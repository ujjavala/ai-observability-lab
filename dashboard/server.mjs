import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { collectSentryData, readPeriod } from './data.mjs';
import {
  getSeerAnalysisStatusWithCli,
  listIssuesForProject,
  listSeerRepositoryStatus,
  SEER_PROJECTS,
  startSeerAnalysisWithCli,
} from './seer.mjs';

const execFileAsync = promisify(execFile);
const root = dirname(fileURLToPath(import.meta.url));
const publicRoot = resolve(root, 'public');
const supportingFiles = new Map([
  ['/docs/methodology.md', resolve(root, '../docs/methodology.md')],
  ['/blog.md', resolve(root, '../blog.md')],
  ['/experiments/workloads.json', resolve(root, '../experiments/workloads.json')],
  ['/results/README.md', resolve(root, '../results/README.md')],
  ['/results/schema.json', resolve(root, '../results/schema.json')],
  ['/results/exact-workloads-2026-12-26.json', resolve(root, '../results/exact-workloads-2026-12-26.json')],
  ['/results/rolling-24h-2026-12-26.json', resolve(root, '../results/rolling-24h-2026-12-26.json')],
  ['/results/model-comparison-pilots-2026-12-26.json', resolve(root, '../results/model-comparison-pilots-2026-12-26.json')],
  ['/results/synthetic-live-2026-12-25.json', resolve(root, '../results/synthetic-live-2026-12-25.json')],
  ['/results/synthetic-live-2026-12-26.json', resolve(root, '../results/synthetic-live-2026-12-26.json')],
]);
const org = 'org-e1';
const port = readPort(process.env.PORT);
const cli = process.env.SENTRY_CLI_PATH || defaultCliPath();
const cacheTtlMs = 15_000;
const cache = new Map();
const inFlight = new Map();
const seerCacheTtlMs = 30_000;
const seerAnalysisCooldownMs = 60_000;
const seerCache = { expiresAt: 0, value: null, request: null };
const listedIssues = new Map();
const activeSeerAnalyses = new Set();
const lastSeerAnalysisAt = new Map();

function defaultCliPath() {
  const localCli = join(homedir(), '.local', 'bin', 'sentry');
  return existsSync(localCli) ? localCli : 'sentry';
}

function readPort(value) {
  if (!value) return 4173;
  const portNumber = Number(value);
  return Number.isInteger(portNumber) && portNumber >= 1024 && portNumber <= 65535
    ? portNumber
    : 4173;
}

async function querySentry({ project, dataset, fields, query, period }) {
  const args = ['explore', `${org}/${project}`, '--dataset', dataset];
  if (query) args.push('--query', query);
  for (const field of fields) args.push('--field', field);
  args.push('--period', period, '--fresh', '--json');
  const { stdout } = await execFileAsync(cli, args, {
    encoding: 'utf8',
    timeout: 25_000,
    maxBuffer: 256 * 1024,
    windowsHide: true,
  });
  const payload = JSON.parse(stdout);
  return Array.isArray(payload.data) ? payload.data : [];
}

async function executeSentryCli(args, { timeoutMs = 25_000, maxBuffer = 256 * 1024 } = {}) {
  const { stdout } = await execFileAsync(cli, args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer,
    windowsHide: true,
  });
  return stdout;
}

async function loadSeerOverview(force = false) {
  if (!force && seerCache.value && seerCache.expiresAt > Date.now()) return seerCache.value;
  if (!force && seerCache.request) return seerCache.request;

  const request = Promise.all(SEER_PROJECTS.map(async (project) => {
    const [issues, repositories] = await Promise.allSettled([
      listIssuesForProject(project.slug, executeSentryCli),
      listSeerRepositoryStatus(project.slug, executeSentryCli),
    ]);
    return {
      slug: project.slug,
      name: project.name,
      issueState: issues.status === 'fulfilled' ? issues.value.state : 'unavailable',
      issues: issues.status === 'fulfilled' ? issues.value.issues : [],
      seerRepositories: repositories.status === 'fulfilled' ? repositories.value.state : 'unavailable',
    };
  })).then((projects) => {
    listedIssues.clear();
    for (const project of projects) {
      if (project.issueState !== 'observed') continue;
      for (const issue of project.issues) {
        listedIssues.set(`${project.slug}\u0000${issue.shortId}`, issue.id);
      }
    }
    const value = { fetchedAt: new Date().toISOString(), projects };
    seerCache.value = value;
    seerCache.expiresAt = Date.now() + seerCacheTtlMs;
    return value;
  }).finally(() => {
    seerCache.request = null;
  });

  seerCache.request = request;
  return request;
}

function isTrustedLoopbackRequest(request) {
  const origin = request.headers.origin;
  const host = request.headers.host;
  const fetchSite = request.headers['sec-fetch-site'];
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  if (!host || !allowedHosts.has(host.toLowerCase()) || (fetchSite && fetchSite !== 'same-origin')) return false;
  if (!origin) return fetchSite === 'same-origin';

  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.protocol === 'http:' &&
      ['127.0.0.1', 'localhost'].includes(parsedOrigin.hostname) &&
      parsedOrigin.host === host &&
      parsedOrigin.port === String(port);
  } catch {
    return false;
  }
}

async function readJsonBody(request, maxBytes = 4096) {
  let body = '';
  for await (const chunk of request) {
    body += chunk.toString();
    if (Buffer.byteLength(body, 'utf8') > maxBytes) throw new Error('Request body too large');
  }
  return JSON.parse(body);
}

async function collectMetrics(period, force = false) {
  const cached = cache.get(period);
  if (!force && cached && cached.expiresAt > Date.now()) return cached.value;
  if (!force && inFlight.has(period)) return inFlight.get(period);

  const promise = collectSentryData(period, querySentry).then((value) => {
    cache.set(period, { value, expiresAt: Date.now() + cacheTtlMs });
    return value;
  }).finally(() => inFlight.delete(period));

  inFlight.set(period, promise);
  return promise;
}

function setSecurityHeaders(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'"
  );
}

function sendJson(response, status, value) {
  setSecurityHeaders(response);
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

async function serveStatic(pathname, response) {
  const supportingFile = supportingFiles.get(pathname);
  const relativePath = pathname === '/' ? 'index.html' : pathname.slice(1);
  const filePath = supportingFile ?? resolve(publicRoot, relativePath);
  if (!supportingFile && filePath !== publicRoot && !filePath.startsWith(`${publicRoot}${sep}`)) {
    response.writeHead(404);
    response.end('Not found');
    return;
  }

  try {
    const body = await readFile(filePath);
    const contentType = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.md': 'text/markdown; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
    }[extname(filePath)] ?? 'application/octet-stream';
    setSecurityHeaders(response);
    response.writeHead(200, { 'Content-Type': contentType });
    response.end(body);
  } catch (error) {
    console.error(`Static route failed for ${pathname}: ${error.message}`);
    response.writeHead(404);
    response.end('Not found');
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');

  if (url.pathname === '/api/seer/issues') {
    if (request.method !== 'GET') {
      sendJson(response, 405, { error: 'Method not allowed' });
      return;
    }
    if (!isTrustedLoopbackRequest(request)) {
      sendJson(response, 403, { error: 'Same-origin local requests only' });
      return;
    }
    try {
      sendJson(response, 200, await loadSeerOverview(url.searchParams.get('refresh') === '1'));
    } catch {
      sendJson(response, 503, { error: 'Sentry issue data is unavailable; no issue payload was returned.' });
    }
    return;
  }

  if (url.pathname === '/api/seer/analyze') {
    if (request.method !== 'POST') {
      sendJson(response, 405, { error: 'Method not allowed' });
      return;
    }
    if (!isTrustedLoopbackRequest(request)) {
      sendJson(response, 403, { error: 'Same-origin local requests only' });
      return;
    }
    if (!String(request.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
      sendJson(response, 415, { error: 'Expected application/json' });
      return;
    }

    try {
      const body = await readJsonBody(request);
      const projectSlug = typeof body?.project === 'string' ? body.project : '';
      const shortId = typeof body?.issue === 'string' ? body.issue : '';
      const key = `${projectSlug}\u0000${shortId}`;
      const issueId = listedIssues.get(key);
      if (!SEER_PROJECTS.some((project) => project.slug === projectSlug) || !issueId) {
        sendJson(response, 404, { error: 'Load an unresolved issue from this project before requesting analysis.' });
        return;
      }
      if (activeSeerAnalyses.has(key)) {
        sendJson(response, 409, { error: 'Seer analysis is already running for this issue.' });
        return;
      }
      const lastRun = lastSeerAnalysisAt.get(key) ?? 0;
      if (Date.now() - lastRun < seerAnalysisCooldownMs) {
        sendJson(response, 429, { error: 'Wait briefly before requesting another analysis for this issue.' });
        return;
      }

      activeSeerAnalyses.add(key);
      try {
        const result = await startSeerAnalysisWithCli(projectSlug, issueId, executeSentryCli);
        lastSeerAnalysisAt.set(key, Date.now());
        sendJson(response, 202, {
          ...result,
          issue: shortId,
          analysisText: 'Sentry Seer is starting root-cause analysis.',
        });
      } finally {
        activeSeerAnalyses.delete(key);
      }
    } catch {
      sendJson(response, 502, { error: 'Seer analysis could not be started. Check local Sentry CLI access and project setup.' });
    }
    return;
  }

  if (url.pathname === '/api/seer/status') {
    if (request.method !== 'GET') {
      sendJson(response, 405, { error: 'Method not allowed' });
      return;
    }
    if (!isTrustedLoopbackRequest(request)) {
      sendJson(response, 403, { error: 'Same-origin local requests only' });
      return;
    }

    const projectSlug = url.searchParams.get('project') ?? '';
    const shortId = url.searchParams.get('issue') ?? '';
    const issueId = listedIssues.get(`${projectSlug}\u0000${shortId}`);
    if (!issueId) {
      sendJson(response, 404, { error: 'Load this unresolved issue before checking its Seer status.' });
      return;
    }

    try {
      sendJson(response, 200, await getSeerAnalysisStatusWithCli(projectSlug, issueId, shortId, executeSentryCli));
    } catch {
      sendJson(response, 502, { error: 'Seer status is unavailable. Check local Sentry CLI access and project setup.' });
    }
    return;
  }

  if (request.method !== 'GET') {
    sendJson(response, 405, { error: 'Method not allowed' });
    return;
  }

  if (url.pathname === '/api/health') {
    sendJson(response, 200, {
      ok: true,
      source: 'local Sentry Explore CLI',
      seerIssueAnalysis: true,
      seerAccessRequired: false,
    });
    return;
  }

  if (url.pathname === '/api/metrics') {
    const period = readPeriod(url.searchParams.get('period'));
    const force = url.searchParams.get('refresh') === '1';
    const data = await collectMetrics(period, force);
    sendJson(response, 200, data);
    return;
  }

  await serveStatic(url.pathname, response);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`AI Observability Lab dashboard listening on http://127.0.0.1:${port}`);
});
