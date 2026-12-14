import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  claimFirstRunPasscode,
  extractBearerToken,
  getAuthStatus,
  revokeSessionToken,
  unlockWithPasscode,
  verifySessionToken,
} from './lib/auth.js';
import { createDbosClient } from './lib/dbosClient.js';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const ROOT_DIR = process.cwd();
const WORKBENCH_PUBLIC_DIR = path.resolve(ROOT_DIR, 'public', 'workbench');

const OPENCODE_VERSION = 'v2.5.1';
const OPENCODE_TARBALL_URL = `https://github.com/anomalyco/opencode/releases/download/${OPENCODE_VERSION}/opencode-linux-x64.tar.gz`;
const OPENCODE_TARBALL_SHA256 = '44fb9fb3de611c98ea42a1f5b5fc016952044f69afafd392b86f867b64291def';
const OPENCODE_BIN_DIR = '/tmp/exoflow-bin';
const OPENCODE_BIN_PATH = path.join(OPENCODE_BIN_DIR, 'opencode');
const OPENCODE_CFG_DIR = '/tmp/exoflow-opencode-cfg';
const TELEMETRY_DIR = '/tmp/exoflow-telemetry';
const CATALOG_CACHE_PATH = path.join(TELEMETRY_DIR, 'catalog.json');
const COOLDOWNS_PATH = path.join(TELEMETRY_DIR, 'cooldowns.json');
const RUNS_LOG_PATH = path.join(TELEMETRY_DIR, 'runs.jsonl');

const PREFERRED_OPENCODE_ORDER = [
  'opencode/deepseek-v4.1-flash-free',
  'opencode/nemotron-3.5-lightning-free',
  'opencode/big-pickle',
  'opencode/mimo-v2.6-flash-free',
  'opencode/flint-v1.1-free',
  'opencode/iceman-free',
  'opencode/hy4-flash-free',
  'opencode/muse-ember-1.1-free',
  'opencode/nemotron-3.5-super-vl-free',
  'opencode/tidepool-alpha-free',
  'opencode/subq-savant-1.4-free',
];

const PREFERRED_NVIDIA_ORDER = [
  'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b',
  'nvidia/moonshotai/kimi-k3.1-pro',
  'nvidia/mistralai/mistral-large-4-1t-a52b',
  'nvidia/minimaxai/minimax-m3.1-flash',
  'nvidia/z-ai/glm-5.3-flash',
];

const NON_CHAT_NVIDIA_RE =
  /embed|nvclip|safety-guard|content-safety|topic-control|synthetic-video-detector|gliner2-pii|riva-translate|cosmos-reason/i;

// Known multimodal capabilities for NVIDIA NIM endpoints alongside live models.dev entries
const NVIDIA_MODALITY_OVERRIDES = {
  'nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning': {
    input: ['text', 'image', 'video', 'audio'],
    output: ['text'],
    attachment: true,
    toolCall: true,
  },
  'nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b': {
    input: ['text', 'image', 'video'],
    output: ['text'],
    attachment: true,
    toolCall: true,
  },
  'nvidia/moonshotai/kimi-k3.1-pro': {
    input: ['text', 'image', 'video'],
    output: ['text'],
    attachment: true,
    toolCall: true,
  },
  'nvidia/mistralai/mistral-large-4-1t-a52b': {
    input: ['text', 'image'],
    output: ['text'],
    attachment: true,
    toolCall: true,
  },
  'nvidia/minimaxai/minimax-m3.1-flash': {
    input: ['text', 'image', 'video'],
    output: ['text'],
    attachment: true,
    toolCall: true,
  },
  'nvidia/z-ai/glm-5.3-flash': {
    input: ['text', 'image'],
    output: ['text'],
    attachment: true,
    toolCall: true,
  },
  'nvidia/stepfun-ai/step-5-preview': {
    input: ['text', 'image'],
    output: ['text'],
    attachment: true,
    toolCall: true,
  },
  'nvidia/google/gemma-3-12b-it': { input: ['text', 'image'], output: ['text'], attachment: true, toolCall: true },
  'nvidia/google/gemma-3-4b-it': { input: ['text', 'image'], output: ['text'], attachment: true, toolCall: false },
  'nvidia/openai/whisper-large-v3': { input: ['audio'], output: ['text'], attachment: true, toolCall: false },
  'nvidia/nvidia/magpie-tts-zeroshot': { input: ['text'], output: ['audio'], attachment: false, toolCall: false },
  'nvidia/qwen/qwen-image-edit': { input: ['text', 'image'], output: ['image'], attachment: true, toolCall: false },
  'nvidia/black-forest-labs/flux_2-klein-4b': { input: ['text'], output: ['image'], attachment: false, toolCall: false },
};

const GIT_DIR = '/tmp/exoflow-git';
const GITHUB_REPO_URL = 'https://github.com/exosystemsnet/exoflow.git';
const GIT_AUTHOR_NAME = 'exosystemsnet';
const GIT_AUTHOR_EMAIL = 'exosystemsnet@gmail.com';

const INTERNAL_TOKEN_PATH = '/tmp/exoflow-internal-token';
const INTERNAL_TOKEN = crypto.randomBytes(32).toString('hex');
fs.writeFileSync(INTERNAL_TOKEN_PATH, INTERNAL_TOKEN, { mode: 0o600 });

const UPSTREAM_URL = (process.env.EXOFLOW_UPSTREAM_URL || 'https://exoflow.exosystems.net').replace(/\/+$/, '');
const PROXY_ENABLED = process.env.EXOFLOW_PROXY_ENABLED === '1';

const CATALOG_DAILY_TTL_MS = 24 * 60 * 60 * 1000;
const KEY_SEAL_PATH = path.join(process.env.EXOFLOW_DBOS_DIR || '/tmp/exoflow-dbos', '.key_seal');

let openCodeInstallPromise = null;
let catalogCache = null;
let catalogRefreshPromise = null;
let dailyCatalogTimer = null;
let dbosReady = false;

function getSealKeyBuffer() {
  const envSeal = (process.env.EXOFLOW_KEY_SEAL || '').trim();
  if (envSeal) {
    return crypto.createHash('sha256').update(envSeal).digest();
  }
  const sealDir = path.dirname(KEY_SEAL_PATH);
  fs.mkdirSync(sealDir, { recursive: true, mode: 0o700 });
  if (fs.existsSync(KEY_SEAL_PATH)) {
    const existing = fs.readFileSync(KEY_SEAL_PATH, 'utf8').trim();
    if (existing.length >= 32) {
      return crypto.createHash('sha256').update(existing).digest();
    }
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(KEY_SEAL_PATH, generated, { mode: 0o600 });
  return crypto.createHash('sha256').update(generated).digest();
}

function sealApiKey(plainText) {
  const key = getSealKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function unsealApiKey(sealed) {
  const parts = String(sealed || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Malformed encrypted key payload');
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', getSealKeyBuffer(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const plain = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return plain.toString('utf8');
}

function maskApiKey(raw) {
  const s = String(raw || '').trim();
  if (!s) return '****';
  if (s.length <= 10) return `${s.slice(0, 2)}****${s.slice(-2)}`;
  return `${s.slice(0, 6)}...${s.slice(-4)}`;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

const dbosClient = createDbosClient({
  rootDir: ROOT_DIR,
  onApprovedTrigger: async (wf) => {
    if (!wf || !wf.clause_id) return;
    await dbosClient.recordEventSafe({
      event_type: 'workflow-trigger',
      author_email: 'orchestrator',
      title: `DBOS scoped trigger activated for ${wf.clause_id}`,
      summary: wf.summary || `Clause ${wf.clause_id} approved with ${(wf.bound_targets || []).length} bound targets.`,
      adr_id: wf.adr_id,
      dbos_workflow_id: wf.workflowId || '',
      metadata: {
        clause_id: wf.clause_id,
        bound_targets: wf.bound_targets || [],
        required_modalities: wf.required_modalities || [],
      },
    });
  },
});

function ensureTelemetryDir() {
  fs.mkdirSync(TELEMETRY_DIR, { recursive: true, mode: 0o700 });
}

function parseKeyList(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function collectEnvKeyPool(prefix) {
  const entries = [];
  const primary = parseKeyList(process.env[prefix]);
  for (const val of primary) {
    entries.push({ envName: prefix, value: val });
  }

  const numbered = [];
  for (const [k, raw] of Object.entries(process.env)) {
    const m = k.match(new RegExp(`^${prefix}_(\\d+)$`));
    if (!m) continue;
    numbered.push({ index: Number(m[1]), envName: k, raw });
  }
  numbered.sort((a, b) => a.index - b.index);
  for (const item of numbered) {
    for (const val of parseKeyList(item.raw)) {
      entries.push({ envName: item.envName, value: val });
    }
  }

  const seen = new Set();
  const pool = [];
  let seq = 1;
  for (const item of entries) {
    if (!item.value || seen.has(item.value)) continue;
    seen.add(item.value);
    const provider = prefix.toLowerCase().replace(/_api_key$/, '');
    const fingerprint = crypto.createHash('sha256').update(item.value).digest('hex').slice(0, 8);
    const slotSuffix = crypto
      .createHash('sha256')
      .update(`${item.envName}:${item.value}`)
      .digest('hex')
      .slice(0, 8);
    pool.push({
      slot: `${provider}_env_${slotSuffix}`,
      legacySlot: `${provider}_${seq}`,
      slotLabel: item.envName,
      envName: item.envName,
      source: 'env',
      enabled: true,
      key: item.value,
      fingerprint,
      maskedPreview: maskApiKey(item.value),
    });
    seq += 1;
  }
  return pool;
}

async function resolveCombinedKeyPool(provider, { enabledOnly = false } = {}) {
  const prefix = provider === 'nvidia' ? 'NVIDIA_API_KEY' : 'OPENCODE_API_KEY';
  const envPool = collectEnvKeyPool(prefix);
  let storedRows = [];
  try {
    const res = await dbosClient.request('GET', '/keys/pool');
    storedRows = Array.isArray(res?.slots) ? res.slots.filter((s) => s.provider === provider) : [];
  } catch {
    storedRows = [];
  }

  const envStored = storedRows.filter((s) => s.source === 'env');
  const combined = envPool.map((item) => {
    const ov =
      envStored.find((s) => s.slot_id === item.slot) ||
      envStored.find((s) => s.fingerprint && s.fingerprint === item.fingerprint) ||
      envStored.find((s) => s.slot_id === item.legacySlot);
    return {
      ...item,
      slotLabel: ov?.slot_label || item.slotLabel,
      enabled: ov ? Boolean(ov.enabled) : true,
    };
  });

  const seenKeys = new Set(combined.map((k) => k.key));
  for (const row of storedRows.filter((s) => s.source === 'managed')) {
    let rawKey = '';
    try {
      rawKey = row.encrypted_key ? unsealApiKey(row.encrypted_key) : '';
    } catch {
      rawKey = '';
    }
    if (!rawKey || seenKeys.has(rawKey)) continue;
    seenKeys.add(rawKey);
    combined.push({
      slot: row.slot_id,
      legacySlot: '',
      slotLabel: row.slot_label || row.slot_id,
      envName: 'managed',
      source: 'managed',
      enabled: Boolean(row.enabled),
      key: rawKey,
      fingerprint: row.fingerprint || crypto.createHash('sha256').update(rawKey).digest('hex').slice(0, 8),
      maskedPreview: row.masked_preview || maskApiKey(rawKey),
    });
  }

  return enabledOnly ? combined.filter((k) => k.enabled) : combined;
}

function computeKeyPoolSignature(openCodeKeys, nvidiaKeys) {
  const digestList = [...(openCodeKeys || []), ...(nvidiaKeys || [])]
    .map((k) => ({
      slot: k.slot,
      fp: k.fingerprint || '',
      enabled: k.enabled !== false,
      label: k.slotLabel || '',
    }))
    .sort((a, b) => a.slot.localeCompare(b.slot));
  return crypto.createHash('sha256').update(JSON.stringify(digestList)).digest('hex');
}

function readCooldowns() {
  ensureTelemetryDir();
  try {
    if (!fs.existsSync(COOLDOWNS_PATH)) return {};
    const parsed = JSON.parse(fs.readFileSync(COOLDOWNS_PATH, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCooldowns(map) {
  ensureTelemetryDir();
  fs.writeFileSync(COOLDOWNS_PATH, JSON.stringify(map, null, 2), { mode: 0o600 });
}

function cooldownKey(provider, keySlot, modelId) {
  return `${provider}:${keySlot}:${modelId}`;
}

function isCandidateCooling(cooldowns, provider, keySlot, modelId, now = Date.now()) {
  const specific = cooldowns[cooldownKey(provider, keySlot, modelId)];
  const keyWide = cooldowns[cooldownKey(provider, keySlot, '*')];
  if (keyWide && Number(keyWide.cooldownUntil) > now) return keyWide;
  if (specific && Number(specific.cooldownUntil) > now) return specific;
  return null;
}

function classifyFailure(errorText = '', exitCode = null, spanMetrics = {}) {
  const msg = String(errorText || '');
  if (/401|403|unauthorized|invalid.*api.?key|authentication/i.test(msg)) {
    return { kind: 'auth', taxonomy: 'auth_error', cooldownMs: 15 * 60_000, keyWide: true };
  }
  if (/429|rate.?limit|too many requests|quota|limit exceeded/i.test(msg)) {
    return { kind: 'rate_limit', taxonomy: 'rate_limit', cooldownMs: 5 * 60_000, keyWide: false };
  }
  if (/404|410|model_not_found|not found|deprecated|unknown model/i.test(msg)) {
    return { kind: 'model_missing', taxonomy: 'transport_error', cooldownMs: 60 * 60_000, keyWide: false, deprecated: true };
  }
  if (/econn|etimedout|enotfound|socket|fetch failed|network|502|503|504/i.test(msg)) {
    return { kind: 'transport', taxonomy: 'transport_error', cooldownMs: 90_000, keyWide: false };
  }
  if (/timeout after/i.test(msg)) {
    return { kind: 'timeout', taxonomy: 'transport_error', cooldownMs: 3 * 60_000, keyWide: false };
  }
  if (spanMetrics.finishReason === 'length' || /truncat|max_tokens|json|schema/i.test(msg)) {
    return { kind: 'truncation', taxonomy: 'truncation_or_schema', cooldownMs: 60_000, keyWide: false };
  }
  if ((spanMetrics.toolSteps || 0) >= 12 && !spanMetrics.hasTextOutput) {
    return { kind: 'loop', taxonomy: 'stalled_loop', cooldownMs: 60_000, keyWide: false };
  }
  return {
    kind: exitCode === 0 ? 'unknown' : 'error',
    taxonomy: 'error',
    cooldownMs: 90_000,
    keyWide: false,
  };
}

function recordTelemetryEvent(entry) {
  ensureTelemetryDir();
  const stamped = { ts: new Date().toISOString(), ...entry };
  try {
    const line = JSON.stringify(stamped);
    fs.appendFileSync(RUNS_LOG_PATH, `${line}\n`, { mode: 0o600 });
    const lines = fs.readFileSync(RUNS_LOG_PATH, 'utf8').trim().split('\n');
    if (lines.length > 500) {
      fs.writeFileSync(RUNS_LOG_PATH, `${lines.slice(-300).join('\n')}\n`, { mode: 0o600 });
    }
  } catch {
    // Telemetry append must not break execution
  }

  let cooldownObj = null;
  if (entry.eventType === 'attempt') {
    const cooldowns = readCooldowns();
    const k = cooldownKey(entry.provider, entry.keySlot, entry.model);
    if (entry.ok) {
      delete cooldowns[k];
      delete cooldowns[cooldownKey(entry.provider, entry.keySlot, '*')];
    } else {
      const cls = classifyFailure(entry.error, entry.exitCode);
      const targetKey = cls.keyWide ? cooldownKey(entry.provider, entry.keySlot, '*') : k;
      const prev = cooldowns[targetKey] || { failCount: 0 };
      cooldownObj = {
        provider: entry.provider,
        keySlot: entry.keySlot,
        keyLabel: entry.keyLabel || entry.envName || entry.keySlot,
        model: cls.keyWide ? '*' : entry.model,
        kind: cls.kind,
        deprecated: Boolean(cls.deprecated),
        failCount: (prev.failCount || 0) + 1,
        lastError: String(entry.error || '').slice(0, 300),
        lastFailedAt: stamped.ts,
        cooldownUntil: Date.now() + cls.cooldownMs,
      };
      cooldowns[targetKey] = cooldownObj;
    }
    writeCooldowns(cooldowns);
  }

  return dbosClient
    .request('POST', '/telemetry/run', { ...stamped, cooldown: cooldownObj })
    .catch(() => ({ ok: false }));
}

function readAllTelemetryRuns() {
  ensureTelemetryDir();
  try {
    if (!fs.existsSync(RUNS_LOG_PATH)) return [];
    return fs
      .readFileSync(RUNS_LOG_PATH, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

function computeModelStats(runs) {
  const byModel = new Map();
  for (const r of runs) {
    if (r.eventType !== 'attempt' || !r.model) continue;
    const key = `${r.provider || 'unknown'}:${r.model}`;
    const entry = byModel.get(key) || {
      provider: r.provider || 'unknown',
      model: r.model,
      runs: 0,
      successes: 0,
      failures: 0,
      totalDurationMs: 0,
      maxDurationMs: 0,
      lastRunAt: null,
      lastError: null,
    };
    entry.runs += 1;
    if (r.ok) {
      entry.successes += 1;
    } else {
      entry.failures += 1;
      entry.lastError = r.error || null;
    }
    const dur = Number(r.durationMs) || 0;
    entry.totalDurationMs += dur;
    if (dur > entry.maxDurationMs) entry.maxDurationMs = dur;
    entry.lastRunAt = r.ts || entry.lastRunAt;
    byModel.set(key, entry);
  }
  return Array.from(byModel.values()).map((e) => ({
    provider: e.provider,
    model: e.model,
    runs: e.runs,
    successes: e.successes,
    failures: e.failures,
    successRate: e.runs > 0 ? Number((e.successes / e.runs).toFixed(3)) : null,
    avgDurationMs: e.runs > 0 ? Math.round(e.totalDurationMs / e.runs) : null,
    maxDurationMs: e.maxDurationMs,
    lastRunAt: e.lastRunAt,
    lastError: e.lastError,
  }));
}

function interleaveProviderCatalogs(listA, listB) {
  const out = [];
  const maxLen = Math.max(listA.length, listB.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (i < listA.length) out.push(listA[i]);
    if (i < listB.length) out.push(listB[i]);
  }
  return out;
}

function scoreAdaptiveCandidate({
  model,
  keySlot,
  taskCategory = 'general',
  contextualStats = [],
  byKeyStats = [],
  globalStats = [],
  recentRuns = [],
  bradleyTerryScores = {},
  totalObserved = 1,
}) {
  const cat = String(taskCategory || 'general').toLowerCase();
  const catStat = contextualStats.find(
    (s) => s.taskCategory === cat && s.keySlot === keySlot && s.model === model
  );
  const keyStat = byKeyStats.find((s) => s.keySlot === keySlot && s.model === model);
  const modStat = globalStats.find((s) => s.model === model);
  const chosen = catStat || keyStat || modStat;

  // Exponentially decayed quality signal from recent runs for this (category, model, keySlot)
  const now = Date.now();
  let decayWeight = 0;
  let decayReward = 0;
  for (const r of recentRuns) {
    if (r.model !== model) continue;
    if (keySlot && r.keySlot !== keySlot && catStat) continue;
    if (catStat && String(r.taskCategory || 'general').toLowerCase() !== cat) continue;
    const ageHrs = Math.max(0, (now - new Date(r.ts).getTime()) / 3_600_000);
    const w = Math.exp(-ageHrs / 72);
    const baseQuality =
      r.outcomeScore != null && Number.isFinite(Number(r.outcomeScore))
        ? Number(r.outcomeScore)
        : r.ok
          ? 1.0
          : 0.0;
    const latEff = 1 - Math.min(0.35, (Number(r.durationMs) || 0) / 240_000);
    const runReward = baseQuality * 0.8 + (r.ok ? latEff * 0.2 : 0);
    decayWeight += w;
    decayReward += w * runReward;
  }

  const n = chosen?.runs || 0;
  const prior =
    decayWeight > 0
      ? decayReward / decayWeight
      : chosen
        ? (chosen.avgOutcomeScore ?? chosen.successRate ?? 0.5) * 0.85 -
          Math.min(0.25, (chosen.avgDurationMs || 0) / 240_000)
        : 0.65;
  const btRaw = bradleyTerryScores?.[model];
  const btScore = btRaw != null && Number.isFinite(Number(btRaw)) ? Number(btRaw) : null;
  const blendedPrior = btScore !== null ? prior * 0.75 + btScore * 0.25 : prior;
  const ucbBonus = 0.25 * Math.sqrt(Math.log(Math.max(2, totalObserved + 1)) / (n + 1));
  return blendedPrior + ucbBonus;
}

function rankModelsByTelemetry(models, stats, context = {}) {
  const {
    taskCategory = 'general',
    contextualStats = [],
    byKeyStats = [],
    recentRuns = [],
    bradleyTerryScores = {},
  } = context;
  const totalObserved = Math.max(
    1,
    stats.reduce((sum, s) => sum + (s.runs || 0), 0)
  );
  return models
    .map((model, idx) => ({
      model,
      idx,
      score: scoreAdaptiveCandidate({
        model,
        keySlot: '',
        taskCategory,
        contextualStats,
        byKeyStats,
        globalStats: stats,
        recentRuns,
        bradleyTerryScores,
        totalObserved,
      }),
    }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
    .map((x) => x.model);
}

function readTelemetrySummary() {
  const allRuns = readAllTelemetryRuns();
  const recentRuns = allRuns.slice(-50);
  const now = Date.now();
  const cooldowns = readCooldowns();
  const activeCooldowns = Object.values(cooldowns)
    .filter((c) => Number(c.cooldownUntil) > now)
    .map((c) => ({
      ...c,
      cooldownUntilIso: new Date(c.cooldownUntil).toISOString(),
    }));
  return {
    ok: true,
    activeCooldowns,
    modelStats: computeModelStats(allRuns),
    modelStatsByKey: [],
    bradleyTerryScores: {},
    recentRuns,
  };
}

async function readTelemetrySummaryAsync() {
  try {
    const dbSummary = await dbosClient.request('GET', '/telemetry/summary');
    if (dbSummary && dbSummary.ok) {
      return dbSummary;
    }
  } catch {
    // Fall back to local ephemeral cache
  }
  return readTelemetrySummary();
}

function sortByPreference(list, preferredOrder) {
  const rank = new Map(preferredOrder.map((m, idx) => [m, idx]));
  return [...list].sort((a, b) => {
    const ra = rank.has(a) ? rank.get(a) : Number.MAX_SAFE_INTEGER;
    const rb = rank.has(b) ? rank.get(b) : Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b);
  });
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

function isSameOriginMutation(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const oHost = new URL(origin).host;
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    return Boolean(expectedHost && oHost === expectedHost);
  } catch {
    return false;
  }
}

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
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

function buildOpenCodeConfig({ nvidiaKey, freeShortWhitelist }) {
  const cfg = {
    $schema: 'https://opencode.ai/config.json',
    enabled_providers: nvidiaKey ? ['opencode', 'nvidia'] : ['opencode'],
    provider: {},
  };
  if (Array.isArray(freeShortWhitelist) && freeShortWhitelist.length > 0) {
    cfg.provider.opencode = { whitelist: freeShortWhitelist };
  }
  if (nvidiaKey) {
    cfg.provider.nvidia = {
      options: {
        baseURL: 'https://integrate.api.nvidia.com/v1',
        apiKey: nvidiaKey,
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

async function fetchModelsDevRegistry() {
  try {
    const resp = await fetch('https://models.dev/api.json', {
      headers: { 'User-Agent': 'ExoFlow-Bridge/1.0' },
      signal: AbortSignal.timeout(8_000),
    });
    if (!resp.ok) return { opencodeFree: {}, nvidiaMeta: {} };
    const payload = await resp.json();

    const rawOc = payload?.opencode?.models || {};
    const opencodeFree = {};
    for (const [shortId, meta] of Object.entries(rawOc)) {
      if (
        meta &&
        meta.status !== 'deprecated' &&
        meta.cost &&
        meta.cost.input === 0 &&
        meta.cost.output === 0
      ) {
        opencodeFree[`opencode/${shortId}`] = {
          name: meta.name || shortId,
          status: meta.status || 'active',
          contextLimit: meta.limit?.context || null,
          outputLimit: meta.limit?.output || null,
          reasoning: Boolean(meta.reasoning),
          toolCall: Boolean(meta.tool_call),
          attachment: Boolean(meta.attachment),
          structuredOutput: Boolean(meta.structured_output),
          modalities: {
            input: Array.isArray(meta.modalities?.input) ? meta.modalities.input : ['text'],
            output: Array.isArray(meta.modalities?.output) ? meta.modalities.output : ['text'],
          },
        };
      }
    }

    const rawNv = payload?.nvidia?.models || {};
    const nvidiaMeta = {};
    for (const [shortId, meta] of Object.entries(rawNv)) {
      if (!meta || meta.status === 'deprecated') continue;
      nvidiaMeta[`nvidia/${shortId}`] = {
        name: meta.name || shortId,
        contextLimit: meta.limit?.context || null,
        outputLimit: meta.limit?.output || null,
        reasoning: Boolean(meta.reasoning),
        toolCall: Boolean(meta.tool_call),
        attachment: Boolean(meta.attachment),
        structuredOutput: Boolean(meta.structured_output),
        modalities: {
          input: Array.isArray(meta.modalities?.input) ? meta.modalities.input : ['text'],
          output: Array.isArray(meta.modalities?.output) ? meta.modalities.output : ['text'],
        },
      };
    }

    return { opencodeFree, nvidiaMeta };
  } catch {
    return { opencodeFree: {}, nvidiaMeta: {} };
  }
}

async function probeOpenCodeCatalogForKey(bin, keyEntry, freeRegistry) {
  const probeHome = path.join('/tmp', `oc-live-probe-${keyEntry.slot}`);
  fs.mkdirSync(path.join(probeHome, 'opencode'), { recursive: true, mode: 0o700 });
  try {
    const { stdout } = await execFileAsync(bin, ['models'], {
      timeout: 20_000,
      env: {
        ...process.env,
        XDG_CONFIG_HOME: probeHome,
        OPENCODE_CONFIG_DIR: path.join(probeHome, 'opencode'),
        OPENCODE_API_KEY: keyEntry.key,
      },
    });
    const allLines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith('opencode/'));
    const hasRegistry = Object.keys(freeRegistry).length > 0;
    const freeIds = allLines.filter((id) =>
      hasRegistry
        ? Object.prototype.hasOwnProperty.call(freeRegistry, id)
        : id.endsWith('-free') || id === 'opencode/big-pickle'
    );
    return {
      ok: true,
      slot: keyEntry.slot,
      legacySlot: keyEntry.legacySlot || '',
      slotLabel: keyEntry.slotLabel || keyEntry.envName,
      envName: keyEntry.envName,
      source: keyEntry.source || 'env',
      enabled: keyEntry.enabled !== false,
      fingerprint: keyEntry.fingerprint,
      maskedPreview: keyEntry.maskedPreview || '',
      freeModels: sortByPreference(freeIds, PREFERRED_OPENCODE_ORDER),
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      slot: keyEntry.slot,
      legacySlot: keyEntry.legacySlot || '',
      slotLabel: keyEntry.slotLabel || keyEntry.envName,
      envName: keyEntry.envName,
      source: keyEntry.source || 'env',
      enabled: keyEntry.enabled !== false,
      fingerprint: keyEntry.fingerprint,
      maskedPreview: keyEntry.maskedPreview || '',
      error: err.message,
      freeModels: [],
      checkedAt: new Date().toISOString(),
    };
  }
}

async function probeNvidiaCatalogForKey(keyEntry) {
  try {
    const resp = await fetch('https://integrate.api.nvidia.com/v1/models', {
      headers: { Authorization: `Bearer ${keyEntry.key}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const payload = await resp.json();
    const rawIds = Array.isArray(payload.data) ? payload.data.map((m) => `nvidia/${m.id}`) : [];
    const chatIds = rawIds.filter((id) => !NON_CHAT_NVIDIA_RE.test(id));
    return {
      ok: true,
      slot: keyEntry.slot,
      legacySlot: keyEntry.legacySlot || '',
      slotLabel: keyEntry.slotLabel || keyEntry.envName,
      envName: keyEntry.envName,
      source: keyEntry.source || 'env',
      enabled: keyEntry.enabled !== false,
      fingerprint: keyEntry.fingerprint,
      maskedPreview: keyEntry.maskedPreview || '',
      chatModels: sortByPreference(chatIds, PREFERRED_NVIDIA_ORDER),
      totalRawModels: rawIds.length,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      slot: keyEntry.slot,
      legacySlot: keyEntry.legacySlot || '',
      slotLabel: keyEntry.slotLabel || keyEntry.envName,
      envName: keyEntry.envName,
      source: keyEntry.source || 'env',
      enabled: keyEntry.enabled !== false,
      fingerprint: keyEntry.fingerprint,
      maskedPreview: keyEntry.maskedPreview || '',
      error: err.message,
      chatModels: [],
      totalRawModels: 0,
      checkedAt: new Date().toISOString(),
    };
  }
}

async function listOpenCodeModels({ force = false } = {}) {
  const now = Date.now();
  const allOpenCodeKeys = await resolveCombinedKeyPool('opencode', { enabledOnly: false });
  const allNvidiaKeys = await resolveCombinedKeyPool('nvidia', { enabledOnly: false });
  const currentPoolSignature = computeKeyPoolSignature(allOpenCodeKeys, allNvidiaKeys);

  if (
    !force &&
    catalogCache &&
    now - catalogCache.fetchedAtMs < CATALOG_DAILY_TTL_MS &&
    catalogCache.payload?.poolSignature === currentPoolSignature
  ) {
    return catalogCache.payload;
  }
  if (!force && fs.existsSync(CATALOG_CACHE_PATH)) {
    try {
      const diskPayload = JSON.parse(fs.readFileSync(CATALOG_CACHE_PATH, 'utf8'));
      const refreshedAtMs = Date.parse(diskPayload?.refreshedAt || '');
      if (
        diskPayload?.ok &&
        diskPayload?.poolSignature === currentPoolSignature &&
        Number.isFinite(refreshedAtMs) &&
        now - refreshedAtMs < CATALOG_DAILY_TTL_MS
      ) {
        catalogCache = { fetchedAtMs: refreshedAtMs, payload: diskPayload };
        return diskPayload;
      }
    } catch {
      // Fall through to fresh probe
    }
  }
  if (!force && catalogRefreshPromise) {
    return catalogRefreshPromise;
  }

  catalogRefreshPromise = (async () => {
    const bin = await ensureOpenCodeInstalled();
    const { opencodeFree, nvidiaMeta } = await fetchModelsDevRegistry();

    const probeOpenCodeItem = async (k) => {
      if (k.enabled === false) {
        return {
          ok: true,
          slot: k.slot,
          legacySlot: k.legacySlot || '',
          slotLabel: k.slotLabel || k.envName,
          envName: k.envName,
          source: k.source || 'env',
          enabled: false,
          fingerprint: k.fingerprint,
          maskedPreview: k.maskedPreview || '',
          freeModels: [],
          checkedAt: new Date().toISOString(),
        };
      }
      return probeOpenCodeCatalogForKey(bin, k, opencodeFree);
    };

    const probeNvidiaItem = async (k) => {
      if (k.enabled === false) {
        return {
          ok: true,
          slot: k.slot,
          legacySlot: k.legacySlot || '',
          slotLabel: k.slotLabel || k.envName,
          envName: k.envName,
          source: k.source || 'env',
          enabled: false,
          fingerprint: k.fingerprint,
          maskedPreview: k.maskedPreview || '',
          chatModels: [],
          totalRawModels: 0,
          checkedAt: new Date().toISOString(),
        };
      }
      return probeNvidiaCatalogForKey(k);
    };

    const opencodeProbes = await Promise.all(allOpenCodeKeys.map(probeOpenCodeItem));
    const nvidiaProbes = await Promise.all(allNvidiaKeys.map(probeNvidiaItem));

    const hasEnabledOpencode = allOpenCodeKeys.some((k) => k.enabled !== false);
    const unionOpenCode = hasEnabledOpencode
      ? sortByPreference(
          Array.from(
            new Set(
              opencodeProbes.flatMap((p) => p.freeModels).length
                ? opencodeProbes.flatMap((p) => p.freeModels)
                : Object.keys(opencodeFree)
            )
          ),
          PREFERRED_OPENCODE_ORDER
        )
      : [];
    const unionNvidia = sortByPreference(
      Array.from(new Set(nvidiaProbes.flatMap((p) => p.chatModels))),
      PREFERRED_NVIDIA_ORDER
    );

    const nvidiaModelMetadata = {};
    for (const id of unionNvidia) {
      const devEntry = nvidiaMeta[id] || {};
      const ov = NVIDIA_MODALITY_OVERRIDES[id] || {};
      nvidiaModelMetadata[id] = {
        name: devEntry.name || id.replace(/^nvidia\//, ''),
        contextLimit: devEntry.contextLimit || null,
        outputLimit: devEntry.outputLimit || null,
        reasoning: Boolean(devEntry.reasoning),
        toolCall: typeof ov.toolCall === 'boolean' ? ov.toolCall : Boolean(devEntry.toolCall ?? true),
        attachment: typeof ov.attachment === 'boolean' ? ov.attachment : Boolean(ov.input || devEntry.attachment),
        structuredOutput: Boolean(devEntry.structuredOutput),
        modalities: {
          input: ov.input || devEntry.modalities?.input || ['text'],
          output: ov.output || devEntry.modalities?.output || ['text'],
        },
      };
    }

    const payload = {
      ok: true,
      version: OPENCODE_VERSION,
      refreshedAt: new Date().toISOString(),
      poolSignature: currentPoolSignature,
      opencodeKeyCount: allOpenCodeKeys.filter((k) => k.enabled !== false).length,
      nvidiaKeyCount: allNvidiaKeys.filter((k) => k.enabled !== false).length,
      opencodeKeySlots: opencodeProbes,
      nvidiaKeySlots: nvidiaProbes,
      freeOpenCodeModels: unionOpenCode,
      freeOpenCodeMetadata: opencodeFree,
      liveNvidiaChatModels: unionNvidia,
      nvidiaModelMetadata,
    };

    ensureTelemetryDir();
    fs.writeFileSync(CATALOG_CACHE_PATH, JSON.stringify(payload, null, 2), { mode: 0o600 });
    catalogCache = { fetchedAtMs: Date.now(), payload };
    return payload;
  })().finally(() => {
    catalogRefreshPromise = null;
  });

  return catalogRefreshPromise;
}

function resolveAttachmentFiles(rawFiles) {
  if (!Array.isArray(rawFiles)) return [];
  const allowedTmp = '/tmp';
  const resolved = [];
  for (const item of rawFiles) {
    if (typeof item !== 'string' || !item.trim()) continue;
    const candidate = path.resolve(ROOT_DIR, item.trim());
    const inRoot = candidate.startsWith(ROOT_DIR + path.sep);
    const inTmp = candidate.startsWith(allowedTmp + path.sep);
    if (!inRoot && !inTmp) {
      throw new Error(`Attachment path outside allowed workspace/tmp: ${item}`);
    }
    if (!fs.existsSync(candidate)) {
      throw new Error(`Attachment file not found: ${item}`);
    }
    resolved.push(candidate);
  }
  return resolved;
}

function modelMatchesCapabilities(modelId, catalog, requirements) {
  const { requiredModalities, requireAttachment, requireStructuredOutput } = requirements;
  const meta = modelId.startsWith('nvidia/')
    ? catalog.nvidiaModelMetadata?.[modelId]
    : catalog.freeOpenCodeMetadata?.[modelId];
  const inputMods = meta?.modalities?.input || ['text'];
  for (const mod of requiredModalities) {
    if (!inputMods.includes(mod)) return false;
  }
  if (requireAttachment && !meta?.attachment && inputMods.every((m) => m === 'text')) {
    return false;
  }
  if (requireStructuredOutput && !meta?.structuredOutput) {
    return false;
  }
  return true;
}

function extractOpenTelemetryMetrics(events, startWallMs, traceId, parentSpanId, spanId, model, provider) {
  let stepStartTs = null;
  let firstOutputTs = null;
  let inputTokens = 0;
  let outputTokens = 0;
  let reasoningTokens = 0;
  let cachedTokens = 0;
  let hasTokenCounts = false;
  let toolSteps = 0;
  let stepStarts = 0;
  let finishReason = '';
  let sessionId = '';
  const spans = [];

  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    if (ev.sessionID && !sessionId) sessionId = String(ev.sessionID);
    const ts = Number(ev.timestamp || ev.part?.time?.start || 0);
    if (ev.type === 'step_start') {
      stepStarts += 1;
      if (stepStartTs === null && ts > 0) stepStartTs = ts;
    } else if (ev.type === 'text' || ev.type === 'tool_use' || ev.type === 'tool') {
      if (firstOutputTs === null) {
        firstOutputTs = ts > 0 ? ts : Number(ev.part?.time?.start || 0) || Date.now();
      }
      if (ev.type === 'tool_use' || ev.type === 'tool') {
        toolSteps += 1;
        spans.push({
          spanId: String(ev.part?.id || `tool-${toolSteps}`),
          parentSpanId: spanId,
          traceId,
          name: `gen_ai.tool.${ev.part?.tool || 'call'}`,
          kind: 'tool',
          timestamp: ts || Date.now(),
        });
      }
    } else if (ev.type === 'step_finish') {
      const part = ev.part || {};
      if (part.reason) finishReason = String(part.reason);
      const tok = part.tokens;
      if (tok && typeof tok === 'object') {
        hasTokenCounts = true;
        inputTokens += Number(tok.input || 0);
        outputTokens += Number(tok.output || 0);
        reasoningTokens += Number(tok.reasoning || 0);
        if (tok.cache && typeof tok.cache === 'object') {
          cachedTokens += Number(tok.cache.read || 0) + Number(tok.cache.write || 0);
        }
      }
      spans.push({
        spanId: String(part.id || `step-${spans.length + 1}`),
        parentSpanId: spanId,
        traceId,
        name: 'gen_ai.chat.step',
        kind: 'model',
        attributes: {
          'gen_ai.system': provider,
          'gen_ai.request.model': model,
          'gen_ai.response.finish_reasons': part.reason ? [part.reason] : [],
          ...(tok ? {
            'gen_ai.usage.input_tokens': Number(tok.input || 0),
            'gen_ai.usage.output_tokens': Number(tok.output || 0),
          } : {}),
        },
        timestamp: ts || Date.now(),
      });
    }
  }

  if (toolSteps === 0 && stepStarts > 1) {
    toolSteps = stepStarts - 1;
  }

  let ttftMs = null;
  if (firstOutputTs !== null) {
    const baseTs = stepStartTs || startWallMs;
    if (baseTs > 0 && firstOutputTs >= baseTs) {
      ttftMs = Math.round(firstOutputTs - baseTs);
    }
  }

  return {
    traceId,
    parentSpanId,
    spanId,
    sessionId,
    ttftMs,
    inputTokens: hasTokenCounts ? inputTokens : null,
    outputTokens: hasTokenCounts ? outputTokens : null,
    reasoningTokens: hasTokenCounts ? reasoningTokens : null,
    cachedTokens: hasTokenCounts ? cachedTokens : null,
    toolSteps,
    finishReason,
    spans,
  };
}

function runOpenCodeAttempt({
  bin,
  prompt,
  model,
  cwd,
  opencodeKey,
  nvidiaKey,
  freeShortWhitelist,
  files,
  traceId = '',
  parentSpanId = '',
  provider = 'opencode',
}) {
  return new Promise((resolve) => {
    const startWallMs = Date.now();
    const spanId = `spn-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const resolvedTraceId = traceId || `trc-${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
    const cfgPath = writeTempOpenCodeConfig(buildOpenCodeConfig({ nvidiaKey, freeShortWhitelist }));
    const args = ['run', '--format', 'json'];
    if (Array.isArray(files)) {
      for (const f of files) {
        args.push('--file', f);
      }
    }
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

    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString('utf8');
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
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

      const spanMetrics = extractOpenTelemetryMetrics(
        events,
        startWallMs,
        resolvedTraceId,
        parentSpanId,
        spanId,
        model,
        provider
      );
      const joinedText = textParts.join('\n').trim();
      spanMetrics.hasTextOutput = Boolean(joinedText);

      const errorEvent = events.find((e) => e.type === 'error');
      const errorMsg =
        errorEvent?.error?.message ||
        (typeof errorEvent?.error === 'string' ? errorEvent.error : '') ||
        stderr.trim() ||
        (code !== 0 ? `Exit code ${code}` : '');

      if (code === 0 && !errorEvent && (textParts.length > 0 || events.length > 0)) {
        resolve({
          ok: true,
          model,
          exitCode: code,
          text: joinedText,
          events,
          spanMetrics,
        });
      } else {
        resolve({
          ok: false,
          model,
          exitCode: code,
          error: errorMsg || `Exit code ${code}`,
          events,
          spanMetrics,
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
  const attachedFiles = resolveAttachmentFiles(body.files);

  const requiredModalities = new Set(
    Array.isArray(body.modalities) ? body.modalities.map((m) => String(m).toLowerCase().trim()).filter(Boolean) : []
  );
  for (const f of attachedFiles) {
    const ext = path.extname(f).toLowerCase();
    if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) requiredModalities.add('image');
    else if (['.mp4', '.mov', '.webm', '.mkv'].includes(ext)) requiredModalities.add('video');
    else if (['.mp3', '.wav', '.ogg', '.m4a', '.flac'].includes(ext)) requiredModalities.add('audio');
    else if (ext === '.pdf') requiredModalities.add('pdf');
  }

  const bin = await ensureOpenCodeInstalled();
  const opencodeKeys = await resolveCombinedKeyPool('opencode', { enabledOnly: true });
  const nvidiaKeys = await resolveCombinedKeyPool('nvidia', { enabledOnly: true });
  if (opencodeKeys.length === 0 && nvidiaKeys.length === 0) {
    return {
      ok: false,
      error: 'No enabled API key configured. Enable or add a credential in Model Telemetry.',
      attempts: [],
    };
  }

  const catalog = await listOpenCodeModels({ force: Boolean(body.refreshCatalog) });
  const freeShortWhitelist = catalog.freeOpenCodeModels.map((id) =>
    id.startsWith('opencode/') ? id.slice('opencode/'.length) : id
  );

  const taskCategory = String(body.taskCategory || body.taskKind || 'general')
    .trim()
    .toLowerCase()
    .slice(0, 64) || 'general';
  const traceId = String(body.traceId || `trc-${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`);
  const parentSpanId = String(body.parentSpanId || `spn-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`);

  const telemetrySummary = await readTelemetrySummaryAsync();
  const telemetryStats = telemetrySummary.modelStats?.length
    ? telemetrySummary.modelStats
    : computeModelStats(readAllTelemetryRuns());
  const rankedModels = rankModelsByTelemetry(
    interleaveProviderCatalogs(catalog.freeOpenCodeModels, catalog.liveNvidiaChatModels),
    telemetryStats,
    {
      taskCategory,
      contextualStats: telemetrySummary.contextualStats || [],
      byKeyStats: telemetrySummary.modelStatsByKey || [],
      recentRuns: telemetrySummary.recentRuns || [],
      bradleyTerryScores: telemetrySummary.bradleyTerryScores || {},
    }
  );

  const hasExplicitModelOrder =
    (Array.isArray(body.models) && body.models.length > 0) ||
    (typeof body.model === 'string' && body.model.trim());

  let orderedModels;
  if (Array.isArray(body.models) && body.models.length > 0) {
    orderedModels = body.models;
  } else if (typeof body.model === 'string' && body.model.trim()) {
    const requested = body.model.trim();
    orderedModels = [requested, ...rankedModels.filter((m) => m !== requested)];
  } else if (Array.isArray(body.providers) && body.providers.length > 0) {
    const allowedProviders = new Set(body.providers);
    orderedModels = rankedModels.filter((m) =>
      m.startsWith('nvidia/') ? allowedProviders.has('nvidia') : allowedProviders.has('opencode')
    );
  } else {
    orderedModels = rankedModels;
  }

  const capReqs = {
    requiredModalities: Array.from(requiredModalities),
    requireAttachment: Boolean(body.requireAttachment) || attachedFiles.length > 0,
    requireStructuredOutput: Boolean(body.structuredOutput),
  };
  if (capReqs.requiredModalities.length > 0 || capReqs.requireStructuredOutput) {
    orderedModels = orderedModels.filter((m) => modelMatchesCapabilities(m, catalog, capReqs));
  }

  if (orderedModels.length === 0) {
    return {
      ok: false,
      error: `No configured peer model supports requested capabilities (${capReqs.requiredModalities.join(', ') || 'standard'})`,
      attempts: [],
    };
  }

  const requestedKeySlot = typeof body.keySlot === 'string' && body.keySlot.trim() ? body.keySlot.trim() : '';
  const candidatePairs = [];
  for (const model of orderedModels) {
    const isNvidia = model.startsWith('nvidia/');
    if (isNvidia) {
      for (const k of nvidiaKeys) {
        if (
          requestedKeySlot &&
          k.slot !== requestedKeySlot &&
          k.legacySlot !== requestedKeySlot &&
          k.envName !== requestedKeySlot &&
          k.slotLabel !== requestedKeySlot
        ) {
          continue;
        }
        const slotInfo = catalog.nvidiaKeySlots.find((s) => s.slot === k.slot);
        if (slotInfo && slotInfo.ok && slotInfo.chatModels.length > 0 && !slotInfo.chatModels.includes(model)) {
          continue;
        }
        candidatePairs.push({ provider: 'nvidia', model, keyInfo: k });
      }
    } else {
      for (const k of opencodeKeys) {
        if (
          requestedKeySlot &&
          k.slot !== requestedKeySlot &&
          k.legacySlot !== requestedKeySlot &&
          k.envName !== requestedKeySlot &&
          k.slotLabel !== requestedKeySlot
        ) {
          continue;
        }
        const slotInfo = catalog.opencodeKeySlots.find((s) => s.slot === k.slot);
        if (slotInfo && slotInfo.ok && slotInfo.freeModels.length > 0 && !slotInfo.freeModels.includes(model)) {
          continue;
        }
        candidatePairs.push({ provider: 'opencode', model, keyInfo: k });
      }
    }
  }

  if (candidatePairs.length === 0) {
    return {
      ok: false,
      error: requestedKeySlot
        ? `No enabled credential matching '${requestedKeySlot}' supports the requested model(s).`
        : 'No enabled API key configured for the requested provider or model.',
      attempts: [],
    };
  }

  const cooldowns = readCooldowns();
  for (const c of telemetrySummary.activeCooldowns || []) {
    if (c.provider && c.keySlot && c.model) {
      cooldowns[cooldownKey(c.provider, c.keySlot, c.model)] = c;
    }
  }
  const now = Date.now();
  const activePairs = [];
  const coolingPairs = [];
  for (const pair of candidatePairs) {
    const c =
      isCandidateCooling(cooldowns, pair.provider, pair.keyInfo.slot, pair.model, now) ||
      (pair.keyInfo.legacySlot
        ? isCandidateCooling(cooldowns, pair.provider, pair.keyInfo.legacySlot, pair.model, now)
        : null);
    if (c) {
      coolingPairs.push({ ...pair, cooldownUntil: Number(c.cooldownUntil) || now });
    } else {
      activePairs.push(pair);
    }
  }
  if (!hasExplicitModelOrder) {
    const totalObserved = Math.max(
      1,
      telemetryStats.reduce((sum, s) => sum + (s.runs || 0), 0)
    );
    activePairs.sort((a, b) => {
      const sa = scoreAdaptiveCandidate({
        model: a.model,
        keySlot: a.keyInfo.slot,
        taskCategory,
        contextualStats: telemetrySummary.contextualStats || [],
        byKeyStats: telemetrySummary.modelStatsByKey || [],
        globalStats: telemetryStats,
        recentRuns: telemetrySummary.recentRuns || [],
        bradleyTerryScores: telemetrySummary.bradleyTerryScores || {},
        totalObserved,
      });
      const sb = scoreAdaptiveCandidate({
        model: b.model,
        keySlot: b.keyInfo.slot,
        taskCategory,
        contextualStats: telemetrySummary.contextualStats || [],
        byKeyStats: telemetrySummary.modelStatsByKey || [],
        globalStats: telemetryStats,
        recentRuns: telemetrySummary.recentRuns || [],
        bradleyTerryScores: telemetrySummary.bradleyTerryScores || {},
        totalObserved,
      });
      return sb - sa;
    });
  }
  coolingPairs.sort((a, b) => a.cooldownUntil - b.cooldownUntil);
  const queue = activePairs.length > 0 ? [...activePairs, ...coolingPairs] : coolingPairs;

  const attempts = [];
  const telemetryPersistPromises = [];
  for (const pair of queue) {
    const t0 = Date.now();
    const runId = `run-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const result = await runOpenCodeAttempt({
      bin,
      prompt,
      model: pair.model,
      cwd,
      opencodeKey: pair.provider === 'opencode' ? pair.keyInfo.key : '',
      nvidiaKey: pair.provider === 'nvidia' ? pair.keyInfo.key : '',
      freeShortWhitelist,
      files: attachedFiles,
      traceId,
      parentSpanId,
      provider: pair.provider,
    });
    const durationMs = Date.now() - t0;
    const sm = result.spanMetrics || {};
    const cls = result.ok ? null : classifyFailure(result.error, result.exitCode, sm);

    const attemptRecord = {
      runId,
      traceId,
      parentSpanId,
      spanId: sm.spanId || '',
      taskCategory,
      eventType: 'attempt',
      provider: pair.provider,
      model: pair.model,
      keySlot: pair.keyInfo.slot,
      keyLabel: pair.keyInfo.slotLabel || pair.keyInfo.envName || pair.keyInfo.slot,
      envName: pair.keyInfo.envName,
      ok: result.ok,
      durationMs,
      ttftMs: sm.ttftMs ?? null,
      inputTokens: sm.inputTokens ?? null,
      outputTokens: sm.outputTokens ?? null,
      reasoningTokens: sm.reasoningTokens ?? null,
      cachedTokens: sm.cachedTokens ?? null,
      toolSteps: sm.toolSteps || 0,
      finishReason: sm.finishReason || '',
      failureCategory: result.ok ? 'ok' : cls?.taxonomy || 'error',
      spans: sm.spans || [],
      exitCode: result.exitCode ?? null,
      error: result.error || null,
    };
    attempts.push(attemptRecord);
    telemetryPersistPromises.push(recordTelemetryEvent(attemptRecord));

    if (result.ok) {
      if (attempts.length > 1 || (body.outcome && typeof body.outcome === 'object')) {
        Promise.allSettled(telemetryPersistPromises)
          .then(async () => {
            if (attempts.length > 1) {
              for (const prior of attempts.slice(0, -1)) {
                await dbosClient
                  .request('POST', '/telemetry/outcome', {
                    runId: prior.runId,
                    traceId,
                    source: 'failover-router',
                    verdict: 'fail',
                    rewardScore: 0.0,
                    reviewerModel: pair.model,
                    deltaNotes: prior.error || prior.failureCategory || 'failover attempt failed',
                  })
                  .catch(() => {});
              }
              await dbosClient
                .request('POST', '/telemetry/outcome', {
                  runId,
                  traceId,
                  source: 'failover-router',
                  verdict: 'pass',
                  rewardScore: 1.0,
                  deltaNotes: `Succeeded after ${attempts.length - 1} failover attempt(s)`,
                })
                .catch(() => {});
            }
            if (body.outcome && typeof body.outcome === 'object') {
              await dbosClient
                .request('POST', '/telemetry/outcome', {
                  runId,
                  traceId,
                  source: body.outcome.source || 'verifier',
                  verdict: body.outcome.verdict || 'pass',
                  ...(body.outcome.rewardScore != null ? { rewardScore: Number(body.outcome.rewardScore) } : {}),
                  reviewerModel: body.outcome.reviewerModel || '',
                  deltaNotes: body.outcome.deltaNotes || '',
                })
                .catch(() => {});
            }
          })
          .catch(() => {});
      }
      dbosClient.recordEventSafe({
        event_type: 'opencode-run',
        author_email: pair.keyInfo.slot,
        title: `Model run completed via ${pair.model}`,
        summary: `Duration ${durationMs}ms across ${attempts.length} attempt(s). Prompt: ${prompt.slice(0, 140)}`,
        files_changed: attachedFiles.map((f) => (f.startsWith(ROOT_DIR) ? path.relative(ROOT_DIR, f) : f)),
        metadata: {
          runId,
          traceId,
          taskCategory,
          provider: pair.provider,
          model: pair.model,
          keySlot: pair.keyInfo.slot,
          durationMs,
          ttftMs: sm.ttftMs ?? null,
          inputTokens: sm.inputTokens ?? null,
          outputTokens: sm.outputTokens ?? null,
          reasoningTokens: sm.reasoningTokens ?? null,
          finishReason: sm.finishReason || '',
          modalities: capReqs.requiredModalities,
        },
      });

      return {
        ok: true,
        runId,
        traceId,
        taskCategory,
        provider: pair.provider,
        model: pair.model,
        keySlot: pair.keyInfo.slot,
        envName: pair.keyInfo.envName,
        durationMs,
        ttftMs: sm.ttftMs ?? null,
        tokens: {
          input: sm.inputTokens ?? null,
          output: sm.outputTokens ?? null,
          reasoning: sm.reasoningTokens ?? null,
          cached: sm.cachedTokens ?? null,
        },
        finishReason: sm.finishReason || '',
        text: result.text,
        events: result.events,
        attempts,
      };
    }
  }

  dbosClient.recordEventSafe({
    event_type: 'opencode-run',
    author_email: 'orchestrator',
    title: 'Model dispatch failed across candidates',
    summary: `Exhausted ${attempts.length} candidates. Prompt: ${prompt.slice(0, 140)}`,
    metadata: { traceId, taskCategory, attemptsCount: attempts.length, modalities: capReqs.requiredModalities },
  });

  return {
    ok: false,
    traceId,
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
      : 'chore: sync ExoFlow workspace docs and workbench';

  const result = await withGitAskPass(pat, async (gitEnv) => {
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
          (f.startsWith('.env.') && f !== '.env.example')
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

  if (result.pushed) {
    dbosClient.recordEventSafe({
      event_type: 'git-push',
      author_email: body.actor || GIT_AUTHOR_EMAIL,
      title: `Pushed commit ${result.commit.slice(0, 8)} to exosystemsnet/exoflow`,
      summary: message,
      files_changed: result.files.slice(0, 30),
      metadata: { commit: result.commit, fileCount: result.files.length },
    });
  }

  return result;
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

async function handleWorkbenchApi(req, res, parsedUrl) {
  const urlPath = parsedUrl.pathname;

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !isSameOriginMutation(req)) {
    sendJson(res, 403, { ok: false, error: 'Cross-origin mutation rejected' });
    return;
  }

  if (urlPath === '/api/workbench/auth/status' && req.method === 'GET') {
    const status = await getAuthStatus(dbosClient, extractBearerToken(req));
    sendJson(res, 200, status);
    return;
  }
  if (urlPath === '/api/workbench/auth/claim' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const result = await claimFirstRunPasscode(dbosClient, body);
    sendJson(res, result.status || (result.ok ? 201 : 400), result);
    return;
  }
  if (urlPath === '/api/workbench/auth/unlock' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const result = await unlockWithPasscode(dbosClient, body);
    sendJson(res, result.status || (result.ok ? 200 : 401), result);
    return;
  }
  if (urlPath === '/api/workbench/auth/logout' && req.method === 'POST') {
    await revokeSessionToken(dbosClient, extractBearerToken(req));
    sendJson(res, 200, { ok: true });
    return;
  }

  const session = await verifySessionToken(dbosClient, extractBearerToken(req));
  if (!session) {
    sendJson(res, 401, { ok: false, error: 'Authentication required' });
    return;
  }

  if (urlPath === '/api/workbench/adrs' && req.method === 'GET') {
    const resData = await dbosClient.request('GET', `/adrs${parsedUrl.search}`);
    sendJson(res, resData.ok ? 200 : resData.status || 500, resData);
    return;
  }
  if (urlPath.startsWith('/api/workbench/adrs/') && req.method === 'GET' && !urlPath.includes('/clause/')) {
    const adrId = encodeURIComponent(decodeURIComponent(urlPath.slice('/api/workbench/adrs/'.length)));
    const resData = await dbosClient.request('GET', `/adrs/${adrId}`);
    sendJson(res, resData.ok ? 200 : resData.status || 404, resData);
    return;
  }
  if (urlPath === '/api/workbench/adrs/clause/edit' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const resData = await dbosClient.request('POST', '/adrs/clause/edit', { ...body, actor: session.actor });
    sendJson(res, resData.ok ? 200 : resData.status || 400, resData);
    return;
  }
  if (urlPath === '/api/workbench/adrs/clause/approve' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const resData = await dbosClient.request('POST', '/adrs/clause/approve', { ...body, actor: session.actor });
    if (resData.ok) {
      dbosClient.dispatchApprovedClauseWorkflows(resData);
      if (body.syncGit) {
        const gitRes = await syncRepoToGitHub({
          message: `chore(adr): approve clause in ADR-${resData.adr_id}`,
          actor: session.actor,
        });
        resData.git = gitRes;
      }
    }
    sendJson(res, resData.ok ? 200 : resData.status || 400, resData);
    return;
  }
  if (urlPath === '/api/workbench/adrs/doc/save' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const resData = await dbosClient.request('POST', '/adrs/doc/save', { ...body, actor: session.actor });
    sendJson(res, resData.ok ? 200 : resData.status || 400, resData);
    return;
  }
  if (urlPath === '/api/workbench/session/events' && req.method === 'GET') {
    const resData = await dbosClient.request('GET', `/session/events${parsedUrl.search}`);
    sendJson(res, resData.ok ? 200 : 500, resData);
    return;
  }
  if (urlPath === '/api/workbench/session/events' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const resData = await dbosClient.request('POST', '/session/events', {
      ...body,
      author_email: body.author_email || session.actor,
    });
    sendJson(res, resData.ok ? 201 : 400, resData);
    return;
  }
  if (urlPath === '/api/workbench/session/context' && req.method === 'GET') {
    const resData = await dbosClient.request('GET', '/session/context');
    sendJson(res, resData.ok ? 200 : 500, resData);
    return;
  }
  if (urlPath === '/api/workbench/session/questions/triage' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const resData = await dbosClient.request('POST', '/session/questions/triage', { ...body, actor: session.actor });
    sendJson(res, resData.ok ? 200 : 400, resData);
    return;
  }
  if (urlPath === '/api/workbench/session/sql' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const resData = await dbosClient.request('POST', '/session/sql', body);
    sendJson(res, resData.ok ? 200 : 400, resData);
    return;
  }
  if (urlPath === '/api/workbench/telemetry' && req.method === 'GET') {
    const [catalog, telemetry, workerHealth] = await Promise.all([
      listOpenCodeModels({ force: false }),
      readTelemetrySummaryAsync(),
      dbosClient.request('GET', '/healthz').catch((e) => ({ ok: false, error: e.message })),
    ]);
    sendJson(res, 200, { ok: true, catalog, telemetry, workerHealth });
    return;
  }
  if (urlPath === '/api/workbench/keys' && req.method === 'GET') {
    const catalog = await listOpenCodeModels({ force: false });
    sendJson(res, 200, {
      ok: true,
      slots: [...(catalog.opencodeKeySlots || []), ...(catalog.nvidiaKeySlots || [])],
    });
    return;
  }
  if (urlPath === '/api/workbench/keys' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const provider = String(body.provider || '').trim().toLowerCase();
    const slotLabel = String(body.label || body.slot_label || '').trim();
    const apiKey = String(body.api_key || '').trim();
    if (!['opencode', 'nvidia'].includes(provider)) {
      sendJson(res, 400, { ok: false, error: "Provider must be 'opencode' or 'nvidia'." });
      return;
    }
    if (!slotLabel || slotLabel.length > 64) {
      sendJson(res, 400, { ok: false, error: 'Key label (1–64 characters) is required.' });
      return;
    }
    if (apiKey.length < 8) {
      sendJson(res, 400, { ok: false, error: 'Valid API key is required.' });
      return;
    }
    const fingerprint = crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 8);
    const slug = slotLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24);
    const slotId = `${provider}_${slug || 'key'}_${fingerprint.slice(0, 4)}`;
    const encryptedKey = sealApiKey(apiKey);
    const maskedPreview = maskApiKey(apiKey);
    const resData = await dbosClient.request('POST', '/keys/upsert', {
      slot_id: slotId,
      provider,
      slot_label: slotLabel,
      encrypted_key: encryptedKey,
      fingerprint,
      masked_preview: maskedPreview,
      source: 'managed',
      enabled: true,
    });
    if (resData.ok) {
      catalogCache = null;
      await listOpenCodeModels({ force: true }).catch(() => {});
    }
    sendJson(res, resData.ok ? 201 : 400, { ...resData, label: slotLabel, masked_preview: maskedPreview, fingerprint });
    return;
  }
  if (urlPath.startsWith('/api/workbench/keys/') && req.method === 'PATCH') {
    const slotId = decodeURIComponent(urlPath.slice('/api/workbench/keys/'.length));
    const body = await readJsonBody(req);
    if (body.action === 'clear_cooldown') {
      const cooldowns = readCooldowns();
      let cleared = 0;
      const legacySlot = typeof body.legacySlot === 'string' ? body.legacySlot : '';
      for (const k of Object.keys(cooldowns)) {
        if (cooldowns[k]?.keySlot === slotId || (legacySlot && cooldowns[k]?.keySlot === legacySlot)) {
          delete cooldowns[k];
          cleared += 1;
        }
      }
      writeCooldowns(cooldowns);
      const dbClear = await dbosClient.request('POST', '/telemetry/cooldown/clear', { keySlot: slotId }).catch(() => ({ cleared: 0 }));
      sendJson(res, 200, { ok: true, slot_id: slotId, cleared: Math.max(cleared, dbClear.cleared || 0) });
      return;
    }

    const statePayload = {
      slot_id: slotId,
      provider: body.provider,
      fingerprint: body.fingerprint,
      masked_preview: body.masked_preview,
    };
    if (body.enabled !== undefined) {
      statePayload.enabled = Boolean(body.enabled);
    }
    if (body.slot_label !== undefined) {
      const trimmedLabel = String(body.slot_label || '').trim();
      if (!trimmedLabel || trimmedLabel.length > 64) {
        sendJson(res, 400, { ok: false, error: 'Key label (1–64 characters) is required.' });
        return;
      }
      statePayload.slot_label = trimmedLabel;
    }
    if (typeof body.api_key === 'string' && body.api_key.trim()) {
      const rawSecret = body.api_key.trim();
      if (rawSecret.length < 8) {
        sendJson(res, 400, { ok: false, error: 'Valid API key is required.' });
        return;
      }
      statePayload.encrypted_key = sealApiKey(rawSecret);
      statePayload.fingerprint = crypto.createHash('sha256').update(rawSecret).digest('hex').slice(0, 8);
      statePayload.masked_preview = maskApiKey(rawSecret);
    }

    const resData = await dbosClient.request('POST', '/keys/state', statePayload);
    if (resData.ok) {
      catalogCache = null;
      await listOpenCodeModels({ force: true }).catch(() => {});
    }
    sendJson(res, resData.ok ? 200 : 400, resData);
    return;
  }
  if (urlPath.startsWith('/api/workbench/keys/') && req.method === 'DELETE') {
    const slotId = decodeURIComponent(urlPath.slice('/api/workbench/keys/'.length));
    const resData = await dbosClient.request('POST', '/keys/delete', { slot_id: slotId });
    if (resData.ok) {
      const cooldowns = readCooldowns();
      for (const k of Object.keys(cooldowns)) {
        if (cooldowns[k]?.keySlot === slotId) delete cooldowns[k];
      }
      writeCooldowns(cooldowns);
      catalogCache = null;
      await listOpenCodeModels({ force: true }).catch(() => {});
    }
    sendJson(res, resData.ok ? 200 : 400, resData);
    return;
  }
  if (urlPath === '/api/workbench/prefs' && req.method === 'GET') {
    const resData = await dbosClient.request('GET', `/prefs?actor=${encodeURIComponent(session.actor)}`);
    sendJson(res, 200, resData);
    return;
  }
  if (urlPath === '/api/workbench/prefs' && req.method === 'PATCH') {
    const body = await readJsonBody(req);
    const resData = await dbosClient.request('POST', '/prefs', { actor: session.actor, prefs: body.prefs || {} });
    sendJson(res, 200, resData);
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Unknown workbench API route' });
}

function serveWorkbenchStatic(res, reqPath) {
  const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(WORKBENCH_PUBLIC_DIR, rel);
  if (resolved !== WORKBENCH_PUBLIC_DIR && !resolved.startsWith(WORKBENCH_PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    const fallback = path.join(WORKBENCH_PUBLIC_DIR, 'index.html');
    if (fs.existsSync(fallback)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(fallback).pipe(res);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(resolved).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
  const urlPath = parsedUrl.pathname;

  if (urlPath === '/healthz') {
    sendJson(res, 200, {
      ok: true,
      opencodeReady: fs.existsSync(OPENCODE_BIN_PATH),
      dbosReady,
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
        const force = parsedUrl.searchParams.get('refresh') === '1';
        const result = await listOpenCodeModels({ force });
        sendJson(res, 200, result);
        return;
      }
      if (urlPath === '/internal/opencode/telemetry' && req.method === 'GET') {
        sendJson(res, 200, await readTelemetrySummaryAsync());
        return;
      }
      if (urlPath === '/internal/opencode/telemetry/outcome' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const resData = await dbosClient.request('POST', '/telemetry/outcome', body);
        sendJson(res, resData.ok ? 201 : 400, resData);
        return;
      }
      if (urlPath === '/internal/opencode/run' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await dispatchOpenCodeRun(body);
        sendJson(res, result.ok ? 200 : 502, result);
        return;
      }
      if (urlPath === '/internal/session/context' && req.method === 'GET') {
        const resData = await dbosClient.request('GET', '/session/context');
        sendJson(res, resData.ok ? 200 : 500, resData);
        return;
      }
      if (urlPath === '/internal/session/events' && req.method === 'GET') {
        const resData = await dbosClient.request('GET', `/session/events${parsedUrl.search}`);
        sendJson(res, resData.ok ? 200 : 500, resData);
        return;
      }
      if (urlPath === '/internal/session/event' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const resData = await dbosClient.request('POST', '/session/events', body);
        sendJson(res, resData.ok ? 201 : 400, resData);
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

  if (urlPath.startsWith('/api/workbench/')) {
    try {
      await handleWorkbenchApi(req, res, parsedUrl);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  serveWorkbenchStatic(res, urlPath);
});

function scheduleDailyCatalogSync() {
  if (dailyCatalogTimer) clearInterval(dailyCatalogTimer);
  listOpenCodeModels({ force: false }).catch((err) => {
    console.error(`Initial model catalog sync skipped: ${err.message}`);
  });
  dailyCatalogTimer = setInterval(() => {
    listOpenCodeModels({ force: true }).catch((err) => {
      console.error(`Daily model catalog sync error: ${err.message}`);
    });
  }, CATALOG_DAILY_TTL_MS);
  dailyCatalogTimer.unref();
}

server.listen(PORT, HOST, () => {
  console.log(`ExoFlow container bridge listening on http://${HOST}:${PORT}`);
  ensureOpenCodeInstalled().catch((err) => {
    console.error(`OpenCode bootstrap error: ${err.message}`);
  });
  dbosClient
    .ensureWorkerRunning()
    .then(() => {
      dbosReady = true;
      scheduleDailyCatalogSync();
    })
    .catch((err) => {
      console.error(`DBOS worker bootstrap error: ${err.message}`);
    });
});

function handleShutdown() {
  if (dailyCatalogTimer) clearInterval(dailyCatalogTimer);
  dbosClient.shutdown();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGTERM', handleShutdown);
process.on('SIGINT', handleShutdown);

