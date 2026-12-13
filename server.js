import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const ROOT_DIR = process.cwd();

const TITLE = 'ExoFlow';
const DESCRIPTION =
  'Software Development Factory tracking simultaneous workflows while orchestrating the simultaneous work of droid workers.';

const OPENCODE_VERSION = 'v2.5.1';
const OPENCODE_TARBALL_URL = `https://github.com/anomalyco/opencode/releases/download/${OPENCODE_VERSION}/opencode-linux-x64.tar.gz`;
const OPENCODE_TARBALL_SHA256 = '44fb9fb3de611c98ea42a1f5b5fc016952044f69afafd392b86f867b64291def';
const OPENCODE_BIN_DIR = '/tmp/exoflow-bin';
const OPENCODE_BIN_PATH = path.join(OPENCODE_BIN_DIR, 'opencode');
const OPENCODE_CFG_DIR = '/tmp/exoflow-opencode-cfg';

const GIT_DIR = '/tmp/exoflow-git';
const GITHUB_REPO_URL = 'https://github.com/exosystemsnet/exoflow.git';
const GIT_AUTHOR_NAME = 'exosystemsnet';
const GIT_AUTHOR_EMAIL = 'exosystemsnet@gmail.com';

const INTERNAL_TOKEN_PATH = '/tmp/exoflow-internal-token';
const INTERNAL_TOKEN = crypto.randomBytes(32).toString('hex');
fs.writeFileSync(INTERNAL_TOKEN_PATH, INTERNAL_TOKEN, { mode: 0o600 });

const UPSTREAM_URL = (process.env.EXOFLOW_UPSTREAM_URL || 'https://exoflow.exosystems.net').replace(/\/+$/, '');
const PROXY_ENABLED = process.env.EXOFLOW_PROXY_ENABLED === '1';

let openCodeInstallPromise = null;

function parseKeyList(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function constantTimeMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAuthorizedInternal(req) {
  const remote = req.socket?.remoteAddress || '';
  const isLoopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  if (!isLoopback) return false;

  const proxyHeaders = ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded', 'via'];
  for (const h of proxyHeaders) {
    if (req.headers[h]) return false;
  }

  const host = String(req.headers.host || '');
  if (!host.startsWith('127.0.0.1:') && !host.startsWith('localhost:')) return false;

  const provided = String(req.headers['x-exoflow-internal-token'] || '');
  return constantTimeMatch(provided, INTERNAL_TOKEN);
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(new Error(`Invalid JSON: ${err.message}`));
      }
    });
    req.on('error', reject);
  });
}

async function ensureOpenCodeInstalled() {
  if (fs.existsSync(OPENCODE_BIN_PATH)) {
    return OPENCODE_BIN_PATH;
  }
  if (openCodeInstallPromise) {
    return openCodeInstallPromise;
  }

  openCodeInstallPromise = (async () => {
    fs.mkdirSync(OPENCODE_BIN_DIR, { recursive: true, mode: 0o700 });
    const tarballPath = path.join(OPENCODE_BIN_DIR, 'opencode.tar.gz');
    try {
      await execFileAsync('curl', ['-fsSL', '-o', tarballPath, OPENCODE_TARBALL_URL], {
        timeout: 120_000,
      });
      const fileBuf = fs.readFileSync(tarballPath);
      const actualSha = crypto.createHash('sha256').update(fileBuf).digest('hex');
      if (actualSha !== OPENCODE_TARBALL_SHA256) {
        throw new Error(`OpenCode checksum mismatch: expected ${OPENCODE_TARBALL_SHA256}, got ${actualSha}`);
      }
      await execFileAsync('tar', ['-xzf', tarballPath, '-C', OPENCODE_BIN_DIR], {
        timeout: 60_000,
      });
      fs.chmodSync(OPENCODE_BIN_PATH, 0o755);
      return OPENCODE_BIN_PATH;
    } finally {
      fs.rmSync(tarballPath, { force: true });
      openCodeInstallPromise = null;
    }
  })();

  return openCodeInstallPromise;
}

function buildOpenCodeConfig({ nvidiaKey }) {
  const cfg = {
    $schema: 'https://opencode.ai/config.json',
  };
  if (nvidiaKey) {
    cfg.provider = {
      nvidia: {
        options: {
          baseURL: 'https://integrate.api.nvidia.com/v1',
          apiKey: nvidiaKey,
        },
      },
    };
  }
  return cfg;
}

function writeTempOpenCodeConfig(cfg) {
  fs.mkdirSync(OPENCODE_CFG_DIR, { recursive: true, mode: 0o700 });
  const cfgPath = path.join(OPENCODE_CFG_DIR, `opencode-${crypto.randomUUID()}.json`);
  fs.writeFileSync(cfgPath, JSON.stringify(cfg), { mode: 0o600 });
  return cfgPath;
}

async function listOpenCodeModels() {
  const bin = await ensureOpenCodeInstalled();
  const opencodeKeys = parseKeyList(process.env.OPENCODE_API_KEY);
  const nvidiaKeys = parseKeyList(process.env.NVIDIA_API_KEY);
  const cfgPath = writeTempOpenCodeConfig(buildOpenCodeConfig({ nvidiaKey: nvidiaKeys[0] || '' }));

  try {
    const { stdout } = await execFileAsync(bin, ['models'], {
      timeout: 30_000,
      env: {
        ...process.env,
        OPENCODE_CONFIG: cfgPath,
        ...(opencodeKeys[0] ? { OPENCODE_API_KEY: opencodeKeys[0] } : {}),
      },
    });
    const allModels = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const freeOpenCode = allModels.filter(
      (m) => m.startsWith('opencode/') && m.toLowerCase().includes('free')
    );

    let liveNvidiaModels = [];
    if (nvidiaKeys[0]) {
      try {
        const resp = await fetch('https://integrate.api.nvidia.com/v1/models', {
          headers: { Authorization: `Bearer ${nvidiaKeys[0]}` },
          signal: AbortSignal.timeout(15_000),
        });
        if (resp.ok) {
          const payload = await resp.json();
          if (Array.isArray(payload.data)) {
            liveNvidiaModels = payload.data.map((m) => `nvidia/${m.id}`);
          }
        }
      } catch {
        // Ignore transient catalog lookup failure
      }
    }

    return {
      ok: true,
      version: OPENCODE_VERSION,
      opencodeKeyCount: opencodeKeys.length,
      nvidiaKeyCount: nvidiaKeys.length,
      freeOpenCodeModels: freeOpenCode,
      configuredNvidiaModels: allModels.filter((m) => m.startsWith('nvidia/')),
      liveNvidiaModels,
    };
  } finally {
    fs.rmSync(cfgPath, { force: true });
  }
}

function runOpenCodeAttempt({ bin, prompt, model, cwd, opencodeKey, nvidiaKey, timeoutMs }) {
  return new Promise((resolve) => {
    const cfgPath = writeTempOpenCodeConfig(buildOpenCodeConfig({ nvidiaKey }));
    const args = ['run', '--format', 'json'];
    if (model) {
      args.push('--model', model);
    }
    args.push(prompt);

    const child = spawn(bin, args, {
      cwd: cwd || ROOT_DIR,
      env: {
        ...process.env,
        OPENCODE_CONFIG: cfgPath,
        ...(opencodeKey ? { OPENCODE_API_KEY: opencodeKey } : {}),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        fs.rmSync(cfgPath, { force: true });
        resolve({ ok: false, error: `Timeout after ${timeoutMs}ms`, stdout, stderr });
      }
    }, timeoutMs);

    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString('utf8');
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fs.rmSync(cfgPath, { force: true });

      const events = [];
      const textParts = [];
      for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const ev = JSON.parse(trimmed);
          events.push(ev);
          if (ev.type === 'text' && ev.part?.text) {
            textParts.push(ev.part.text);
          } else if (typeof ev.text === 'string') {
            textParts.push(ev.text);
          }
        } catch {
          // Ignore non-JSON lines
        }
      }

      const errorEvent = events.find((e) => e.type === 'error');
      if (code === 0 && !errorEvent && (textParts.length > 0 || events.length > 0)) {
        resolve({
          ok: true,
          model,
          text: textParts.join('\n').trim(),
          events,
        });
      } else {
        resolve({
          ok: false,
          model,
          exitCode: code,
          error: errorEvent?.error?.message || stderr.trim() || `Exit code ${code}`,
          events,
        });
      }
    });
  });
}

async function dispatchOpenCodeRun(body) {
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) {
    throw new Error('prompt is required');
  }
  const cwd = typeof body.cwd === 'string' && body.cwd.startsWith(ROOT_DIR) ? body.cwd : ROOT_DIR;
  const timeoutMs = Number(body.timeoutMs) > 0 ? Math.min(Number(body.timeoutMs), 240_000) : 90_000;

  const bin = await ensureOpenCodeInstalled();
  const opencodeKeys = parseKeyList(process.env.OPENCODE_API_KEY);
  const nvidiaKeys = parseKeyList(process.env.NVIDIA_API_KEY);

  const catalog = await listOpenCodeModels();
  const defaultCandidates = [
    ...catalog.freeOpenCodeModels,
    ...catalog.configuredNvidiaModels,
  ];
  const requestedModels = Array.isArray(body.models)
    ? body.models
    : typeof body.model === 'string' && body.model.trim()
      ? [body.model.trim(), ...defaultCandidates.filter((m) => m !== body.model.trim())]
      : defaultCandidates;

  const attempts = [];
  for (const model of requestedModels) {
    const isNvidia = model.startsWith('nvidia/');
    const keyPool = isNvidia ? nvidiaKeys : opencodeKeys.length ? opencodeKeys : [''];
    if (isNvidia && keyPool.length === 0) continue;

    for (let idx = 0; idx < keyPool.length; idx += 1) {
      const result = await runOpenCodeAttempt({
        bin,
        prompt,
        model,
        cwd,
        opencodeKey: isNvidia ? '' : keyPool[idx],
        nvidiaKey: isNvidia ? keyPool[idx] : '',
        timeoutMs,
      });
      attempts.push({ model, keyIndex: idx, ok: result.ok, error: result.error || null });
      if (result.ok) {
        return {
          ok: true,
          model,
          keyIndex: idx,
          text: result.text,
          events: result.events,
          attempts,
        };
      }
    }
  }

  return {
    ok: false,
    error: 'All configured OpenCode and NVIDIA model/key candidates failed',
    attempts,
  };
}

async function withGitAskPass(pat, fn) {
  const askPassPath = path.join('/tmp', `exoflow-askpass-${crypto.randomUUID()}.sh`);
  fs.writeFileSync(
    askPassPath,
    '#!/bin/sh\ncase "$1" in\n  *Username*) printf "%s\\n" "x-access-token" ;;\n  *) printf "%s\\n" "$EXOFLOW_GIT_PAT" ;;\nesac\n',
    { mode: 0o700 }
  );
  const gitEnv = {
    ...process.env,
    GIT_ASKPASS: askPassPath,
    GIT_TERMINAL_PROMPT: '0',
    EXOFLOW_GIT_PAT: pat,
  };
  try {
    return await fn(gitEnv);
  } finally {
    fs.rmSync(askPassPath, { force: true });
  }
}

async function runGit(args, env, workTree = null) {
  const fullArgs = ['--git-dir', GIT_DIR];
  if (workTree) {
    fullArgs.push('--work-tree', workTree);
  }
  fullArgs.push(...args);
  return execFileAsync('git', fullArgs, { env, timeout: 60_000 });
}

async function syncRepoToGitHub(body) {
  const pat = (process.env.GITHUB_PAT || '').trim();
  if (!pat) {
    throw new Error('GITHUB_PAT is not configured in the server runtime');
  }
  const message =
    typeof body.message === 'string' && body.message.trim()
      ? body.message.trim()
      : 'chore: sync ExoFlow workspace docs and bootstrap';

  return withGitAskPass(pat, async (gitEnv) => {
    if (!fs.existsSync(path.join(GIT_DIR, 'HEAD'))) {
      fs.rmSync(GIT_DIR, { recursive: true, force: true });
      await execFileAsync('git', ['clone', '--bare', GITHUB_REPO_URL, GIT_DIR], {
        env: gitEnv,
        timeout: 60_000,
      });
    } else {
      await runGit(['fetch', 'origin', '+refs/heads/main:refs/heads/main'], gitEnv);
    }

    await runGit(['config', 'user.name', GIT_AUTHOR_NAME], gitEnv);
    await runGit(['config', 'user.email', GIT_AUTHOR_EMAIL], gitEnv);
    await runGit(['symbolic-ref', 'HEAD', 'refs/heads/main'], gitEnv);
    await runGit(['reset', '--mixed', 'refs/heads/main'], gitEnv, ROOT_DIR);
    await runGit(['add', '-A'], gitEnv, ROOT_DIR);
    await runGit(['rm', '-r', '--cached', '--ignore-unmatch', '.aistudio'], gitEnv, ROOT_DIR);

    const { stdout: stagedRaw } = await runGit(['diff', '--cached', '--name-only'], gitEnv, ROOT_DIR);
    const stagedFiles = stagedRaw
      .split(/\r?\n/)
      .map((f) => f.trim())
      .filter(Boolean);

    const { stdout: addedRaw } = await runGit(
      ['diff', '--cached', '--name-only', '--diff-filter=ACMR'],
      gitEnv,
      ROOT_DIR
    );
    const forbidden = addedRaw
      .split(/\r?\n/)
      .map((f) => f.trim())
      .filter(Boolean)
      .filter(
        (f) =>
          f.startsWith('public/assets/aistudio/') ||
          f.startsWith('.aistudio/') ||
          f === '.env' ||
          f.startsWith('.env.')
      );
    if (forbidden.length > 0) {
      await runGit(['reset', '--mixed', 'refs/heads/main'], gitEnv, ROOT_DIR);
      throw new Error(`Refusing to stage sensitive paths: ${forbidden.join(', ')}`);
    }

    if (stagedFiles.length === 0) {
      const { stdout: headSha } = await runGit(['rev-parse', 'HEAD'], gitEnv);
      return { ok: true, pushed: false, commit: headSha.trim(), files: [] };
    }

    await runGit(['commit', '-m', message], gitEnv, ROOT_DIR);
    await runGit(['push', 'origin', 'refs/heads/main:refs/heads/main'], gitEnv);
    const { stdout: headSha } = await runGit(['rev-parse', 'HEAD'], gitEnv);

    return {
      ok: true,
      pushed: true,
      commit: headSha.trim(),
      files: stagedFiles,
    };
  });
}

function proxyToUpstream(req, res) {
  const target = new URL(req.url || '/', UPSTREAM_URL);
  const client = target.protocol === 'https:' ? https : http;
  const headers = { ...req.headers, host: target.host };
  delete headers['x-exoflow-internal-token'];

  const proxyReq = client.request(
    target,
    { method: req.method, headers },
    (proxyRes) => {
      const outHeaders = { ...proxyRes.headers };
      delete outHeaders['x-frame-options'];
      if (typeof outHeaders['content-security-policy'] === 'string') {
        outHeaders['content-security-policy'] = outHeaders['content-security-policy'].replace(
          /frame-ancestors[^;]*(;|$)/i,
          ''
        );
      }
      res.writeHead(proxyRes.statusCode || 502, outHeaders);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      sendJson(res, 502, { ok: false, error: `Upstream proxy error: ${err.message}` });
    }
  });

  req.pipe(proxyReq);
}

const readinessHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${TITLE}</title>
    <meta name="description" content="${DESCRIPTION}" />
    <meta property="og:title" content="${TITLE}" />
    <meta property="og:description" content="${DESCRIPTION}" />
    <style>
      :root {
        color-scheme: dark;
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #0b0d12;
        color: #e5e7eb;
      }
      main {
        max-width: 34rem;
        padding: 2rem;
        border: 1px solid #1f2430;
        border-radius: 0.75rem;
        background: #11151e;
      }
      h1 {
        margin: 0 0 0.75rem;
        font-size: 1.5rem;
        font-weight: 600;
        letter-spacing: -0.02em;
      }
      p {
        margin: 0;
        line-height: 1.6;
        color: #9ca3af;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>ExoFlow</h1>
      <p>AI Studio container bridge active on port ${PORT}. Orchestration ADRs are in progress prior to deploying exoflow.exosystems.net.</p>
    </main>
  </body>
</html>
`;

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/healthz') {
    sendJson(res, 200, {
      ok: true,
      opencodeReady: fs.existsSync(OPENCODE_BIN_PATH),
      proxyEnabled: PROXY_ENABLED,
    });
    return;
  }

  if (urlPath.startsWith('/internal/')) {
    if (!isAuthorizedInternal(req)) {
      sendJson(res, 403, { ok: false, error: 'Forbidden' });
      return;
    }

    try {
      if (urlPath === '/internal/opencode/models' && req.method === 'GET') {
        const result = await listOpenCodeModels();
        sendJson(res, 200, result);
        return;
      }
      if (urlPath === '/internal/opencode/run' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await dispatchOpenCodeRun(body);
        sendJson(res, result.ok ? 200 : 502, result);
        return;
      }
      if (urlPath === '/internal/git/sync' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await syncRepoToGitHub(body);
        sendJson(res, 200, result);
        return;
      }
      sendJson(res, 404, { ok: false, error: 'Unknown internal route' });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  if (PROXY_ENABLED) {
    proxyToUpstream(req, res);
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(readinessHtml);
});

server.listen(PORT, HOST, () => {
  console.log(`ExoFlow container bridge listening on http://${HOST}:${PORT}`);
  ensureOpenCodeInstalled().catch((err) => {
    console.error(`OpenCode bootstrap error: ${err.message}`);
  });
});
