import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const UV_VERSION = '0.7.12';
const UV_TARBALL_URL = `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-x86_64-unknown-linux-gnu.tar.gz`;
const UV_TARBALL_SHA256 = '735891fb553d0be129f3aa39dc8e9c4c49aaa76ec17f7dfb6a732e79a714873a';
const BIN_DIR = '/tmp/exoflow-bin';
const UV_BIN_PATH = path.join(BIN_DIR, 'uv');
const PY_VENV_DIR = '/tmp/exoflow-pyvenv';
const PY_BIN_PATH = path.join(PY_VENV_DIR, 'bin', 'python');

const WORKER_HOST = '127.0.0.1';
const WORKER_PORT = Number(process.env.EXOFLOW_DBOS_PORT || 3177);
const WORKER_URL = `http://${WORKER_HOST}:${WORKER_PORT}`;
const WORKER_TOKEN = crypto.randomBytes(32).toString('hex');

export function createDbosClient({ rootDir, onApprovedTrigger }) {
  let bootstrapPromise = null;
  let startPromise = null;
  let workerProc = null;

  async function ensurePythonRuntime() {
    if (fs.existsSync(PY_BIN_PATH)) {
      try {
        await execFileAsync(PY_BIN_PATH, ['-c', 'import dbos, psycopg'], { timeout: 10_000 });
        return PY_BIN_PATH;
      } catch {
        // Reinstall packages if incomplete
      }
    }
    if (bootstrapPromise) return bootstrapPromise;

    bootstrapPromise = (async () => {
      fs.mkdirSync(BIN_DIR, { recursive: true, mode: 0o700 });
      if (!fs.existsSync(UV_BIN_PATH)) {
        const tgzPath = path.join(BIN_DIR, 'uv.tar.gz');
        try {
          await execFileAsync('curl', ['-fsSL', '-o', tgzPath, UV_TARBALL_URL], { timeout: 90_000 });
          const actualSha = crypto.createHash('sha256').update(fs.readFileSync(tgzPath)).digest('hex');
          if (actualSha !== UV_TARBALL_SHA256) {
            throw new Error(`uv SHA256 mismatch: expected ${UV_TARBALL_SHA256}, got ${actualSha}`);
          }
          await execFileAsync(
            'tar',
            ['-xzf', tgzPath, '--strip-components=1', '-C', BIN_DIR, 'uv-x86_64-unknown-linux-gnu/uv'],
            { timeout: 60_000 }
          );
          fs.chmodSync(UV_BIN_PATH, 0o755);
        } finally {
          fs.rmSync(tgzPath, { force: true });
        }
      }

      if (!fs.existsSync(PY_BIN_PATH)) {
        await execFileAsync(UV_BIN_PATH, ['venv', PY_VENV_DIR, '--python', 'python3'], { timeout: 60_000 });
      }
      await execFileAsync(
        UV_BIN_PATH,
        ['pip', 'install', '--python', PY_BIN_PATH, 'dbos', 'psycopg[binary]'],
        { timeout: 120_000 }
      );
      return PY_BIN_PATH;
    })().finally(() => {
      bootstrapPromise = null;
    });

    return bootstrapPromise;
  }

  async function isWorkerHealthy() {
    try {
      const resp = await fetch(`${WORKER_URL}/healthz`, { signal: AbortSignal.timeout(1500) });
      return resp.ok;
    } catch {
      return false;
    }
  }

  async function ensureWorkerRunning() {
    if (await isWorkerHealthy()) return true;
    if (startPromise) return startPromise;

    startPromise = (async () => {
      const pyBin = await ensurePythonRuntime();
      if (await isWorkerHealthy()) return true;

      const scriptPath = path.join(rootDir, 'scripts', 'dbos_worker.py');
      if (!fs.existsSync(scriptPath)) {
        throw new Error('scripts/dbos_worker.py not found');
      }

      if (!workerProc || workerProc.killed || workerProc.exitCode !== null) {
        workerProc = spawn(pyBin, [scriptPath], {
          cwd: rootDir,
          env: {
            ...process.env,
            PYTHONUNBUFFERED: '1',
            EXOFLOW_ROOT_DIR: rootDir,
            EXOFLOW_DBOS_HOST: WORKER_HOST,
            EXOFLOW_DBOS_PORT: String(WORKER_PORT),
            EXOFLOW_WORKER_TOKEN: WORKER_TOKEN,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });

        let exitError = null;
        workerProc.stdout.on('data', (chunk) => {
          const text = chunk.toString('utf8').trim();
          if (text) console.log(`[dbos-worker] ${text}`);
        });
        workerProc.stderr.on('data', (chunk) => {
          const text = chunk.toString('utf8').trim();
          if (text) {
            console.error(`[dbos-worker] ${text}`);
            exitError = text.slice(-300);
          }
        });
        workerProc.on('exit', (code) => {
          console.warn(`[dbos-worker] exited with code ${code}`);
          workerProc = null;
          if (!exitError) exitError = `Worker exited with code ${code}`;
        });

        const deadline = Date.now() + 60_000;
        while (Date.now() < deadline) {
          if (await isWorkerHealthy()) return true;
          if (!workerProc) {
            throw new Error(exitError || 'Python DBOS worker exited during startup');
          }
          await new Promise((r) => setTimeout(r, 250));
        }
        throw new Error('Timed out waiting for Python DBOS worker startup');
      }
      const deadline = Date.now() + 60_000;
      while (Date.now() < deadline) {
        if (await isWorkerHealthy()) return true;
        await new Promise((r) => setTimeout(r, 250));
      }
      throw new Error('Timed out waiting for Python DBOS worker startup');
    })().finally(() => {
      startPromise = null;
    });

    return startPromise;
  }

  async function request(method, routePath, body = null) {
    await ensureWorkerRunning();
    const url = `${WORKER_URL}${routePath}`;
    const opts = {
      method,
      headers: {
        'x-exoflow-worker-token': WORKER_TOKEN,
      },
      signal: AbortSignal.timeout(45_000),
    };
    if (body !== null && method !== 'GET' && method !== 'HEAD') {
      opts.headers['Content-Type'] = 'application/json; charset=utf-8';
      opts.body = JSON.stringify(body);
    }

    const resp = await fetch(url, opts);
    const text = await resp.text();
    let parsed = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { ok: false, error: text || `HTTP ${resp.status}` };
    }
    if (!resp.ok && typeof parsed.status !== 'number') {
      parsed.status = resp.status;
    }
    return parsed;
  }

  async function recordEventSafe(event) {
    try {
      return await request('POST', '/session/events', event);
    } catch (err) {
      console.error(`[dbos-client] recordEvent error: ${err.message}`);
      return { ok: false, error: err.message };
    }
  }

  async function dispatchApprovedClauseWorkflows(result) {
    if (typeof onApprovedTrigger === 'function' && result && Array.isArray(result.triggeredWorkflows)) {
      for (const wf of result.triggeredWorkflows) {
        onApprovedTrigger(wf).catch((err) => {
          console.error(`[dbos-client] approved trigger dispatch error: ${err.message}`);
        });
      }
    }
  }

  function shutdown() {
    if (workerProc && !workerProc.killed) {
      workerProc.kill('SIGTERM');
    }
  }

  return {
    ensurePythonRuntime,
    ensureWorkerRunning,
    request,
    recordEventSafe,
    dispatchApprovedClauseWorkflows,
    shutdown,
  };
}
