import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { collectSentryData, readPeriod } from './data.mjs';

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
  ['/results/synthetic-live-2026-12-25.json', resolve(root, '../results/synthetic-live-2026-12-25.json')],
  ['/results/synthetic-live-2026-12-26.json', resolve(root, '../results/synthetic-live-2026-12-26.json')],
]);
const org = 'org-e1';
const port = readPort(process.env.PORT);
const cli = process.env.SENTRY_CLI_PATH || defaultCliPath();
const cacheTtlMs = 15_000;
const cache = new Map();
const inFlight = new Map();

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
  if (request.method !== 'GET') {
    sendJson(response, 405, { error: 'Method not allowed' });
    return;
  }

  if (url.pathname === '/api/health') {
    sendJson(response, 200, { ok: true, source: 'local Sentry Explore CLI' });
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
