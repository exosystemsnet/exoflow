const TOKEN_STORAGE_KEY = 'exoflow_workbench_token';

const SQL_PRESETS = {
  events:
    "SELECT event_type, adr_id, author_email, title, created_at FROM session_events WHERE event_type IN ('decision', 'discussion', 'doc-edit', 'opencode-run') ORDER BY created_at DESC",
  adrs: 'SELECT adr_id, status, adr_type, title, version, updated_at FROM adr_documents ORDER BY adr_id ASC',
  pending:
    "SELECT adr_id, status, section_kind, heading_text, version, updated_at FROM adr_clauses WHERE status != 'accepted' OR version > 1 ORDER BY updated_at DESC, adr_id ASC, sort_order ASC",
  triggers:
    "SELECT adr_id, trigger_kind, old_status, new_status, status, result_summary, created_at FROM adr_trigger_events WHERE result_summary <> '' ORDER BY created_at DESC",
  runs:
    'SELECT provider, key_label, model, task_category, failure_category, ok, duration_ms, ttft_ms, output_tokens, outcome_score, created_at FROM inference_runs ORDER BY created_at DESC',
};

const SQL_PRESET_LABELS = {
  events: 'Decisions & Discussions',
  adrs: 'ADR Status Overview',
  pending: 'Pending & Edited Clauses',
  triggers: 'Trigger Executions',
  runs: 'Model Run Latency',
};

const HUMAN_COLUMN_LABELS = {
  event_id: 'Event ID',
  event_type: 'Event Type',
  adr_id: 'ADR',
  author_email: 'Author',
  created_at: 'Timestamp',
  updated_at: 'Updated',
  adr_type: 'Category',
  clause_id: 'Clause',
  clause_heading: 'Clause',
  section_kind: 'Section',
  heading_text: 'Heading',
  heading: 'Heading',
  status: 'Status',
  old_status: 'Previous Status',
  new_status: 'New Status',
  trigger_kind: 'Trigger',
  transition: 'Transition',
  result_summary: 'Outcome',
  bound_targets: 'Targets',
  bound_targets_json: 'Targets',
  required_modalities: 'Modalities',
  required_modalities_json: 'Modalities',
  dbos_workflow_id: 'Workflow',
  file_path: 'File Path',
  parent_adr_id: 'Parent ADR',
  sort_order: 'Order',
  version: 'Version',
  title: 'Title',
  summary: 'Summary',
  repo_id: 'Repository',
  branch: 'Branch',
  visibility: 'Visibility',
  provider: 'Provider',
  key_slot: 'API Key',
  keySlot: 'API Key',
  key_label: 'API Key',
  keyLabel: 'API Key',
  slot_id: 'API Key',
  slot_label: 'Label',
  label: 'Label',
  source: 'Source',
  key_preview: 'Key',
  masked_preview: 'Key',
  state: 'Status',
  health: 'Health',
  models: 'Models',
  actions: 'Actions',
  model: 'Model',
  modalities: 'Modalities',
  context: 'Context Window',
  context_limit: 'Context Window',
  runs: 'Runs',
  success_rate: 'Success Rate',
  avg_latency_ms: 'Avg Latency',
  max_latency_ms: 'Max Latency',
  duration_ms: 'Duration',
  fail_count: 'Failures',
  failCount: 'Failures',
  cooldown_until: 'Cooldown Expires',
  cooldownUntil: 'Cooldown Expires',
  last_error: 'Last Error',
  lastError: 'Last Error',
  kind: 'Reason',
  outcome: 'Outcome',
  detail: 'Detail',
  time: 'Timestamp',
  ok: 'Succeeded',
  exit_code: 'Exit Code',
  trace_id: 'Trace',
  task_category: 'Task',
  ttft_ms: 'First Token',
  input_tokens: 'Input Tokens',
  output_tokens: 'Output Tokens',
  reasoning_tokens: 'Reasoning Tokens',
  cached_tokens: 'Cached Tokens',
  tool_steps: 'Tool Steps',
  finish_reason: 'Finish Reason',
  failure_category: 'Outcome Class',
  outcome_score: 'Quality Score',
  reward_score: 'Quality Score',
  reviewer_model: 'Reviewer',
  delta_notes: 'Audit Notes',
};

const state = {
  token: sessionStorage.getItem(TOKEN_STORAGE_KEY) || '',
  authStatus: null,
  activeTab: 'adrs',
  userSelectedTab: false,
  prefs: {
    activeTab: 'adrs',
    selectedAdrId: '011',
    adrStatusFilter: 'all',
    docMode: 'clauses',
    sidebarWidth: 296,
    panelOpen: {
      'adr-triggers': true,
      'session-timeline': true,
      'sql-workbench': true,
      'telemetry-keys': true,
      'telemetry-catalog': true,
      'telemetry-cooldowns': true,
    },
    timelineFilters: {
      q: '',
      visibility: 'all',
      author: 'all',
      event_type: 'all',
      sort: 'newest',
    },
  },
  adrs: [],
  adrSearch: '',
  expandedParentAdrs: new Set(), // Non-persisted per UI uniformity rules
  expandedClauseIds: new Set(), // Non-persisted; all ADR clause cards default collapsed
  currentAdrDetail: null,
  editingClauseId: null,
  lastDiff: '',
  timelineEvents: [],
  timelineAuthors: [],
  expandedEventIds: new Set(), // Non-persisted; all timeline rows default collapsed
  sqlLastResult: null,
  sqlCatFilters: {},
  activeSqlPresetKey: 'events',
  activeSqlPresetLabel: SQL_PRESET_LABELS.events,
  telemetry: null,
  editingKeySlot: null,
};

const $ = (id) => document.getElementById(id);

function showToast(msg, isError = false) {
  const bar = $('toast-bar');
  bar.textContent = msg;
  bar.classList.toggle('is-error', Boolean(isError));
  bar.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => bar.classList.add('hidden'), 6000);
}

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }
  if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json; charset=utf-8';
    options.body = JSON.stringify(options.body);
  }
  const resp = await fetch(url, { ...options, headers });
  const data = await resp.json().catch(() => ({ ok: false, error: `HTTP ${resp.status}` }));
  if (resp.status === 401 && url !== '/api/workbench/auth/unlock' && url !== '/api/workbench/auth/claim') {
    state.token = '';
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    await bootstrapAuth();
    throw new Error('Session expired; please unlock again.');
  }
  if (!resp.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

function savePrefsNow() {
  clearTimeout(savePrefsDebounced._timer);
  if (!state.token) return;
  apiFetch('/api/workbench/prefs', {
    method: 'PATCH',
    body: { prefs: state.prefs },
  }).catch(() => {
    // Ignore background preference sync failures
  });
}

function savePrefsDebounced() {
  clearTimeout(savePrefsDebounced._timer);
  savePrefsDebounced._timer = setTimeout(() => {
    savePrefsNow();
  }, 350);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatLocalTimestamp(isoStr) {
  if (!isoStr) return '';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return String(isoStr).slice(0, 19);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(
    dt.getMinutes()
  )}:${pad2(dt.getSeconds())}`;
}

function formatCompactTimestamp(isoStr) {
  if (!isoStr) return '';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return String(isoStr).slice(0, 16);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(
    dt.getMinutes()
  )}`;
}

function formatHumanColumnLabel(col) {
  if (!col) return '';
  if (HUMAN_COLUMN_LABELS[col]) return HUMAN_COLUMN_LABELS[col];
  return String(col)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase())
    .replace(/\b(Id|Adr|Dbos|Api|Url)\b/gi, (m) => m.toUpperCase());
}

const SECTION_KIND_LABELS = {
  context: 'Context',
  decision_drivers: 'Decision Drivers',
  considered_options: 'Considered Options',
  decision_outcome: 'Decision Outcome',
  consequences: 'Consequences',
  confirmers: 'Confirmation',
  pros_and_cons: 'Pros and Cons',
  more_information: 'More Information',
  preamble: 'Overview',
  section: 'Section',
};

const CATEGORY_LABELS = {
  architecture: 'Architecture',
  governance: 'Governance',
  spec: 'Specification',
  plan: 'Implementation Plan',
  glossary: 'Canonical Glossary',
  'session-log': 'Session Log',
};

const TRIGGER_KIND_LABELS = {
  clause_approved: 'Clause Approved',
  clause_edited: 'Clause Edited',
  clause_created: 'Clause Created',
  doc_approved: 'Document Approved',
  awaiting_approval: 'Awaiting Approval',
  dispatched: 'Dispatched',
  recorded: 'Recorded',
};

const EVENT_TYPE_LABELS = {
  decision: 'Decision',
  discussion: 'Discussion',
  'doc-edit': 'Doc Edit',
  'workflow-trigger': 'Workflow Trigger',
  'opencode-run': 'Model Run',
  'git-push': 'Git Push',
  work: 'Work',
  'chat-turn': 'Chat Turn',
};

function formatHumanSlug(raw, map = {}) {
  const s = String(raw || '').trim();
  if (!s) return '—';
  const low = s.toLowerCase();
  if (map[low]) return map[low];
  return s
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

function formatSectionKindLabel(kind) {
  const k = String(kind || '').trim().toLowerCase();
  if (!k) return 'Section';
  if (SECTION_KIND_LABELS[k]) return SECTION_KIND_LABELS[k];
  return k.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

function formatProviderName(provider) {
  const p = String(provider || '').toLowerCase();
  if (p === 'opencode') return 'OpenCode';
  if (p === 'nvidia') return 'NVIDIA NIM';
  return provider || 'Unknown';
}

function formatDurationMs(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return '—';
  const n = Math.round(Number(ms));
  if (n < 1000) return `${n} ms`;
  return `${(n / 1000).toFixed(2)} s`;
}

function formatCount(val) {
  if (val == null || val === '' || !Number.isFinite(Number(val))) return '—';
  return Number(val).toLocaleString('en-US');
}

function statusClass(status) {
  const s = String(status || '').toLowerCase();
  if (
    s === 'accepted' ||
    s === 'active' ||
    s === 'resolved' ||
    s === 'dispatched' ||
    s === 'decision' ||
    s === 'enabled' ||
    s === 'ready' ||
    s === 'succeeded' ||
    s === 'yes'
  ) {
    return 'status-accepted';
  }
  if (
    s === 'amended' ||
    s === 'promoted' ||
    s === 'doc-edit' ||
    s === 'doc edit' ||
    s === 'workflow-trigger' ||
    s === 'workflow trigger' ||
    s === 'git-push' ||
    s === 'git push' ||
    s === 'opencode-run' ||
    s === 'model run'
  ) {
    return 'status-amended';
  }
  if (s === 'rejected' || s === 'error' || s === 'failed' || s === 'no') {
    return 'status-danger';
  }
  return 'status-proposed';
}

function cleanEventTitle(raw) {
  return String(raw || '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripMarkdownPlain(text) {
  return String(text || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .trim();
}

function isSafeLinkHref(rawUrl) {
  const u = String(rawUrl || '').trim();
  if (!u) return false;
  if (u.startsWith('#') || (u.startsWith('/') && !u.startsWith('//')) || u.startsWith('./')) {
    return true;
  }
  try {
    const parsed = new URL(u);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function appendInlineFormatted(parent, text) {
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\[[^\]]+\]\([^)]+\)|\*[^*\s][^*]*\*)/g;
  const str = String(text || '');
  let lastIndex = 0;
  let match;

  while ((match = tokenRegex.exec(str)) !== null) {
    if (match.index > lastIndex) {
      parent.appendChild(document.createTextNode(str.slice(lastIndex, match.index)));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      const code = document.createElement('code');
      code.textContent = token.slice(1, -1);
      parent.appendChild(code);
    } else if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      const strong = document.createElement('strong');
      appendInlineFormatted(strong, token.slice(2, -2));
      parent.appendChild(strong);
    } else if (token.startsWith('~~') && token.endsWith('~~') && token.length > 4) {
      const del = document.createElement('del');
      appendInlineFormatted(del, token.slice(2, -2));
      parent.appendChild(del);
    } else if (token.startsWith('[') && token.includes('](')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch && isSafeLinkHref(linkMatch[2])) {
        const a = document.createElement('a');
        a.href = linkMatch[2].trim();
        if (linkMatch[2].trim().startsWith('http')) {
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        appendInlineFormatted(a, linkMatch[1]);
        parent.appendChild(a);
      } else {
        parent.appendChild(document.createTextNode(linkMatch ? linkMatch[1] : token));
      }
    } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      const em = document.createElement('em');
      appendInlineFormatted(em, token.slice(1, -1));
      parent.appendChild(em);
    } else {
      parent.appendChild(document.createTextNode(token));
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < str.length) {
    parent.appendChild(document.createTextNode(str.slice(lastIndex)));
  }
}

function renderSafeMarkdown(container, md) {
  container.replaceChildren();
  const lines = String(md || '').split(/\r?\n/);

  let start = 0;
  if (lines[0]?.trim() === '---') {
    const endIdx = lines.indexOf('---', 1);
    if (endIdx !== -1) start = endIdx + 1;
  }

  let listStack = [];
  let tableRows = [];
  let quoteLines = [];

  function flushList() {
    if (listStack.length > 0) {
      container.appendChild(listStack[0].el);
      listStack = [];
    }
  }

  function flushQuote() {
    if (quoteLines.length === 0) return;
    const bq = document.createElement('blockquote');
    renderSafeMarkdown(bq, quoteLines.join('\n'));
    container.appendChild(bq);
    quoteLines = [];
  }

  function flushTable() {
    if (tableRows.length === 0) return;
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const tbody = document.createElement('tbody');
    tableRows.forEach((rowCells, idx) => {
      if (idx === 1 && rowCells.every((c) => /^[:\s-]+$/.test(c))) return;
      const tr = document.createElement('tr');
      for (const cell of rowCells) {
        const el = document.createElement(idx === 0 ? 'th' : 'td');
        appendInlineFormatted(el, cell.trim());
        tr.appendChild(el);
      }
      if (idx === 0) thead.appendChild(tr);
      else tbody.appendChild(tr);
    });
    table.append(thead, tbody);
    container.appendChild(table);
    tableRows = [];
  }

  for (let i = start; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (/^<!--\s*exoflow:clause/.test(trimmed) || trimmed === '<!-- DBOS_TIMELINE_SNAPSHOT_START -->' || trimmed === '<!-- DBOS_TIMELINE_SNAPSHOT_END -->') {
      continue;
    }

    if (trimmed.startsWith('>')) {
      flushList();
      flushTable();
      quoteLines.push(trimmed.replace(/^>\s?/, ''));
      continue;
    }
    flushQuote();

    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      flushList();
      tableRows.push(trimmed.slice(1, -1).split('|'));
      continue;
    }
    flushTable();

    if (!trimmed) {
      flushList();
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushList();
      container.appendChild(document.createElement('hr'));
      continue;
    }

    if (trimmed.startsWith('```')) {
      flushList();
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      const block = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        block.push(lines[i]);
        i += 1;
      }
      code.textContent = block.join('\n');
      pre.appendChild(code);
      container.appendChild(pre);
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      flushList();
      const h = document.createElement(`h${hMatch[1].length}`);
      appendInlineFormatted(h, hMatch[2]);
      container.appendChild(h);
      continue;
    }

    const liMatch = raw.match(/^(\s*)([*+-]|\d+\.)\s+(.+)$/);
    if (liMatch) {
      const indent = liMatch[1].replace(/\t/g, '  ').length;
      const ordered = /^\d+\./.test(liMatch[2]);
      const tagName = ordered ? 'ol' : 'ul';

      while (listStack.length > 0 && indent < listStack[listStack.length - 1].indent) {
        listStack.pop();
      }
      if (listStack.length === 0) {
        listStack.push({ indent, tag: tagName, el: document.createElement(tagName) });
      } else {
        const top = listStack[listStack.length - 1];
        if (indent > top.indent && top.el.lastElementChild) {
          const sub = document.createElement(tagName);
          top.el.lastElementChild.appendChild(sub);
          listStack.push({ indent, tag: tagName, el: sub });
        } else if (top.tag !== tagName && listStack.length === 1) {
          flushList();
          listStack.push({ indent, tag: tagName, el: document.createElement(tagName) });
        }
      }

      const li = document.createElement('li');
      appendInlineFormatted(li, liMatch[3]);
      listStack[listStack.length - 1].el.appendChild(li);
      continue;
    }

    flushList();
    const p = document.createElement('p');
    appendInlineFormatted(p, trimmed);
    container.appendChild(p);
  }
  flushQuote();
  flushList();
  flushTable();
}

function renderDiff(container, diffText) {
  container.replaceChildren();
  const text = (diffText || '').trim();
  if (!text) {
    container.textContent = 'No differences detected against saved disk Markdown.';
    return;
  }
  for (const line of text.split('\n')) {
    const span = document.createElement('span');
    if (line.startsWith('+') && !line.startsWith('+++')) span.className = 'diff-line-add';
    else if (line.startsWith('-') && !line.startsWith('---')) span.className = 'diff-line-del';
    else if (line.startsWith('@@')) span.className = 'diff-line-hunk';
    span.textContent = line;
    container.appendChild(span);
  }
}

/* ==================== UNIFORM INFO PANEL PERSISTENCE ==================== */
function applyAllPanelStates() {
  const map = state.prefs.panelOpen || {};
  document.querySelectorAll('.info-panel[data-panel-id]').forEach((panel) => {
    const id = panel.dataset.panelId;
    const isOpen = map[id] !== false;
    panel.classList.toggle('is-collapsed', !isOpen);
    const header = panel.querySelector('.info-panel-header');
    if (header) header.setAttribute('aria-expanded', String(isOpen));
  });
}

function toggleInfoPanel(panel) {
  const id = panel.dataset.panelId;
  if (!id) return;
  if (!state.prefs.panelOpen || typeof state.prefs.panelOpen !== 'object') {
    state.prefs.panelOpen = {};
  }
  const nextOpen = panel.classList.contains('is-collapsed');
  state.prefs.panelOpen[id] = nextOpen;
  panel.classList.toggle('is-collapsed', !nextOpen);
  const header = panel.querySelector('.info-panel-header');
  if (header) header.setAttribute('aria-expanded', String(nextOpen));
  savePrefsDebounced();
}

function bindUniformInfoPanels() {
  document.querySelectorAll('.info-panel[data-panel-id]').forEach((panel) => {
    const header = panel.querySelector('.info-panel-header');
    if (!header) return;
    header.addEventListener('click', (e) => {
      if (e.target.closest('button, select, input, a, label')) return;
      toggleInfoPanel(panel);
    });
    header.addEventListener('keydown', (e) => {
      if (e.target !== header) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleInfoPanel(panel);
      }
    });
  });
}

/* ==================== RESIZABLE SIDEBAR SPLITTER ==================== */
function applySidebarWidth(widthPx) {
  const grid = $('workbench-grid');
  const requested = Math.round(Number(widthPx) || 296);
  const maxAllowed = grid && grid.clientWidth > 260 ? grid.clientWidth - 160 : requested;
  const clamped = Math.min(maxAllowed, Math.max(120, requested));
  state.prefs.sidebarWidth = clamped;
  document.documentElement.style.setProperty('--sidebar-width', `${clamped}px`);
  return clamped;
}

function bindSidebarResizer() {
  const resizer = $('sidebar-resizer');
  const grid = $('workbench-grid');
  if (!resizer || !grid) return;

  let dragging = false;

  resizer.addEventListener('pointerdown', (e) => {
    dragging = true;
    resizer.classList.add('is-dragging');
    resizer.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  resizer.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const rect = grid.getBoundingClientRect();
    applySidebarWidth(e.clientX - rect.left);
  });

  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    resizer.classList.remove('is-dragging');
    if (resizer.hasPointerCapture(e.pointerId)) {
      resizer.releasePointerCapture(e.pointerId);
    }
    savePrefsDebounced();
  };

  resizer.addEventListener('pointerup', endDrag);
  resizer.addEventListener('pointercancel', endDrag);

  resizer.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      applySidebarWidth((state.prefs.sidebarWidth || 296) - 20);
      savePrefsDebounced();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      applySidebarWidth((state.prefs.sidebarWidth || 296) + 20);
      savePrefsDebounced();
    }
  });
}

/* ==================== TAB SWITCHING ==================== */
function setActiveTab(tabName, { manual = false } = {}) {
  const validTab = ['adrs', 'timeline', 'telemetry'].includes(tabName) ? tabName : 'adrs';
  if (manual) {
    state.userSelectedTab = true;
  }
  state.activeTab = validTab;
  state.prefs.activeTab = validTab;
  if (manual) savePrefsNow();
  else savePrefsDebounced();

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === validTab);
  });
  $('view-adrs').classList.toggle('hidden', validTab !== 'adrs');
  $('view-timeline').classList.toggle('hidden', validTab !== 'timeline');
  $('view-telemetry').classList.toggle('hidden', validTab !== 'telemetry');

  if (validTab === 'timeline') loadTimelineEvents();
  if (validTab === 'telemetry') loadTelemetry();
}

/* ==================== ADRS & DOCS WORKBENCH ==================== */
async function loadAdrList(autoSelect = true) {
  const data = await apiFetch('/api/workbench/adrs');
  state.adrs = data.documents || [];
  renderAdrTree();
  if (!autoSelect) return;
  const targetId = state.prefs.selectedAdrId || state.adrs[0]?.adr_id;
  if (targetId && state.adrs.some((d) => d.adr_id === targetId)) {
    await selectAdr(targetId);
  } else if (state.adrs.length > 0) {
    await selectAdr(state.adrs[0].adr_id);
  }
}

function buildAdrTreeItem(doc, isChild, childCount = 0) {
  const rowWrap = document.createElement('div');
  rowWrap.className = 'doc-tree-row';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'doc-tree-item';
  if (isChild) btn.classList.add('is-child');
  if (state.currentAdrDetail?.document?.adr_id === doc.adr_id) {
    btn.classList.add('is-selected');
  }

  const title = document.createElement('span');
  title.className = 'doc-tree-title';
  const cleanTitle = stripMarkdownPlain(doc.title.replace(/^\d{3}(?:-\d{3})?\.\s*/, ''));
  if (doc.adr_id === 'session') {
    title.textContent = 'docs/session.md';
  } else if (doc.adr_id === 'glossary') {
    title.textContent = 'docs/glossary.md';
  } else if (doc.slug === 'spec' || doc.slug === 'plan') {
    const kindTitle = doc.slug === 'spec' ? 'Spec' : 'Plan';
    const stripped = cleanTitle.replace(/^\d{3}\s+(?:Functional\s+)?(?:Spec|Implementation\s+Plan|Plan):\s*/i, '');
    title.textContent = `${kindTitle} — ${stripped}`;
  } else {
    title.textContent = `${doc.adr_id} — ${cleanTitle}`;
  }

  const sub = document.createElement('span');
  sub.className = 'doc-tree-sub';
  const st = document.createElement('span');
  st.className = `status-label ${statusClass(doc.status)}`;
  st.textContent = doc.status;
  const sep = document.createElement('span');
  sep.textContent = '·';
  const cnt = document.createElement('span');
  cnt.className = 'mono-nums';
  cnt.textContent = `${doc.clauseCounts?.accepted ?? 0}/${doc.clauseCounts?.total ?? 0} clauses`;

  sub.append(st, sep, cnt);
  btn.append(title, sub);
  btn.addEventListener('click', () => selectAdr(doc.adr_id));
  rowWrap.appendChild(btn);

  if (!isChild && childCount > 0) {
    const isExpanded = state.expandedParentAdrs.has(doc.adr_id);
    const branchBtn = document.createElement('button');
    branchBtn.type = 'button';
    branchBtn.className = 'doc-tree-branch-btn';
    branchBtn.setAttribute('aria-expanded', String(isExpanded));
    branchBtn.title = isExpanded ? `Collapse ${childCount} child ADR(s)` : `Expand ${childCount} child ADR(s)`;
    branchBtn.textContent = isExpanded ? `-${childCount}` : `+${childCount}`;
    branchBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.expandedParentAdrs.has(doc.adr_id)) state.expandedParentAdrs.delete(doc.adr_id);
      else state.expandedParentAdrs.add(doc.adr_id);
      renderAdrTree();
    });
    rowWrap.appendChild(branchBtn);
  }

  return rowWrap;
}

function renderAdrTree() {
  const list = $('adr-tree-list');
  list.replaceChildren();

  const statusFilter = state.prefs.adrStatusFilter || 'all';
  const q = state.adrSearch.trim().toLowerCase();

  document.querySelectorAll('[data-adr-status]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.adrStatus === statusFilter);
  });

  const matchesDoc = (doc) => {
    if (statusFilter !== 'all' && doc.status !== statusFilter) return false;
    if (q) {
      const hay = `${doc.adr_id} ${doc.title} ${doc.file_path} ${(doc.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  const docById = new Map(state.adrs.map((d) => [d.adr_id, d]));
  const childrenByParent = new Map();
  const topLevel = [];

  for (const doc of state.adrs) {
    if (doc.parent_adr_id && docById.has(doc.parent_adr_id)) {
      const arr = childrenByParent.get(doc.parent_adr_id) || [];
      arr.push(doc);
      childrenByParent.set(doc.parent_adr_id, arr);
    } else {
      topLevel.push(doc);
    }
  }

  let visibleCount = 0;
  const forceShowMatches = Boolean(q || statusFilter !== 'all');

  for (const parent of topLevel) {
    const allChildren = childrenByParent.get(parent.adr_id) || [];
    const matchingChildren = allChildren.filter(matchesDoc);
    const parentMatches = matchesDoc(parent);

    if (!parentMatches && matchingChildren.length === 0) continue;

    const li = document.createElement('li');
    li.className = 'doc-tree-node';
    li.appendChild(buildAdrTreeItem(parent, false, allChildren.length));
    visibleCount += 1;

    const showChildren = forceShowMatches ? matchingChildren : state.expandedParentAdrs.has(parent.adr_id) ? allChildren : [];
    for (const child of showChildren) {
      li.appendChild(buildAdrTreeItem(child, true, 0));
      visibleCount += 1;
    }

    list.appendChild(li);
  }

  $('adr-tree-meta').textContent = `${visibleCount} of ${state.adrs.length} documents`;
}

async function selectAdr(adrId) {
  const data = await apiFetch(`/api/workbench/adrs/${encodeURIComponent(adrId)}`);
  state.currentAdrDetail = data;
  state.editingClauseId = null;
  state.expandedClauseIds.clear();
  state.prefs.selectedAdrId = adrId;
  savePrefsDebounced();
  renderAdrTree();
  renderCurrentAdr();
}

function setDocMode(mode) {
  state.prefs.docMode = mode;
  savePrefsDebounced();
  document.querySelectorAll('[data-doc-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.docMode === mode);
  });
  $('doc-mode-clauses').classList.toggle('hidden', mode !== 'clauses');
  $('doc-mode-markdown').classList.toggle('hidden', mode !== 'markdown');
  $('doc-mode-raw').classList.toggle('hidden', mode !== 'raw');
  $('doc-mode-diff').classList.toggle('hidden', mode !== 'diff');

  if (mode === 'diff') {
    const rawCurrent = $('raw-md-textarea').value;
    const saved = state.currentAdrDetail?.document?.raw_md || '';
    if (rawCurrent !== saved) {
      renderDiff($('diff-output'), computeClientLineDiff(saved, rawCurrent, state.currentAdrDetail?.document?.file_path));
    } else {
      renderDiff($('diff-output'), state.lastDiff);
    }
  }
}

function computeClientLineDiff(oldText, newText, filePath) {
  const a = String(oldText || '').split('\n');
  const b = String(newText || '').split('\n');
  const out = [`--- a/${filePath || 'doc.md'}`, `+++ b/${filePath || 'doc.md'}`];
  const max = Math.max(a.length, b.length);
  let changes = 0;
  for (let i = 0; i < max; i += 1) {
    if (a[i] === b[i]) continue;
    changes += 1;
    out.push(`@@ line ${i + 1} @@`);
    if (i < a.length) out.push(`-${a[i]}`);
    if (i < b.length) out.push(`+${b[i]}`);
  }
  return changes > 0 ? out.join('\n') : '';
}

function renderCurrentAdr() {
  const detail = state.currentAdrDetail;
  if (!detail?.document) {
    $('doc-empty-state').classList.remove('hidden');
    $('doc-detail-container').classList.add('hidden');
    return;
  }
  $('doc-empty-state').classList.add('hidden');
  $('doc-detail-container').classList.remove('hidden');

  const { document: doc, clauses = [], triggers = [] } = detail;
  $('doc-kicker').textContent = `${doc.file_path} · ${formatHumanSlug(doc.adr_type, CATEGORY_LABELS)}`;
  const docTitleEl = $('doc-title');
  docTitleEl.replaceChildren();
  appendInlineFormatted(docTitleEl, doc.title);

  const metaLine = $('doc-meta-line');
  metaLine.replaceChildren();
  const statusSpan = document.createElement('span');
  statusSpan.className = `status-label ${statusClass(doc.status)}`;
  statusSpan.textContent = doc.status.toUpperCase();
  const verSpan = document.createElement('span');
  verSpan.className = 'mono-nums';
  verSpan.textContent = `v${doc.version} · ${formatLocalTimestamp(doc.updated_at)}`;
  const tagText = (doc.tags || []).length ? `Tags: ${(doc.tags || []).join(', ')}` : '';
  metaLine.append(statusSpan, document.createTextNode(' · '), verSpan);
  if (tagText) {
    metaLine.append(document.createTextNode(' · '), document.createTextNode(tagText));
  }

  const hasPending = doc.adr_id !== 'session' && clauses.some((c) => c.status !== 'accepted');
  $('btn-approve-doc').classList.toggle('hidden', !hasPending);

  $('raw-md-textarea').value = doc.raw_md || '';
  const mdBox = $('markdown-render-box');
  mdBox.className = 'markdown-article md-prose';
  renderSafeMarkdown(mdBox, doc.raw_md || '');

  const clauseList = $('clause-list');
  clauseList.replaceChildren();

  for (const cl of clauses) {
    const isEditing = state.editingClauseId === cl.clause_id;
    const isExpanded = isEditing || state.expandedClauseIds.has(cl.clause_id);
    const card = document.createElement('div');
    card.className = `clause-row${isExpanded ? '' : ' is-collapsed'}`;

    const top = document.createElement('div');
    top.className = 'clause-top';
    top.setAttribute('role', 'button');
    top.tabIndex = 0;
    top.setAttribute('aria-expanded', String(isExpanded));

    const toggleClause = () => {
      if (state.expandedClauseIds.has(cl.clause_id)) {
        state.expandedClauseIds.delete(cl.clause_id);
        if (state.editingClauseId === cl.clause_id) state.editingClauseId = null;
      } else {
        state.expandedClauseIds.add(cl.clause_id);
      }
      renderCurrentAdr();
    };

    top.addEventListener('click', (e) => {
      if (e.target.closest('button, a, input, select, textarea')) return;
      toggleClause();
    });
    top.addEventListener('keydown', (e) => {
      if (e.target !== top) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleClause();
      }
    });

    const left = document.createElement('div');
    left.className = 'clause-top-left';
    const heading = document.createElement('h3');
    heading.className = 'clause-heading';
    appendInlineFormatted(heading, cl.heading_text || cl.section_kind);

    const meta = document.createElement('div');
    meta.className = 'clause-meta';
    const st = document.createElement('span');
    st.className = `status-label ${statusClass(cl.status)}`;
    st.textContent = cl.status;
    const cidSpan = document.createElement('span');
    cidSpan.className = 'mono-nums';
    cidSpan.textContent = `${formatSectionKindLabel(cl.section_kind)} · v${cl.version}`;
    meta.append(st, document.createTextNode(' · '), cidSpan);
    left.append(heading, meta);

    const actions = document.createElement('div');
    actions.className = 'clause-actions';

    if (doc.adr_id !== 'session') {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-secondary btn-compact';
      editBtn.textContent = isEditing ? 'Close Editor' : 'Edit Clause';
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isEditing) {
          state.editingClauseId = null;
        } else {
          state.editingClauseId = cl.clause_id;
          state.expandedClauseIds.add(cl.clause_id);
        }
        renderCurrentAdr();
      });
      actions.appendChild(editBtn);

      if (cl.status !== 'accepted') {
        const approveBtn = document.createElement('button');
        approveBtn.type = 'button';
        approveBtn.className = 'btn btn-primary btn-compact';
        approveBtn.textContent = 'Approve Clause';
        approveBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          handleApproveClause(cl.clause_id, null);
        });
        actions.appendChild(approveBtn);
      }
    }

    top.append(left, actions);
    card.appendChild(top);

    const body = document.createElement('div');
    body.className = 'clause-body md-prose';
    if (String(cl.body_md || '').trim()) {
      renderSafeMarkdown(body, cl.body_md);
    } else {
      const p = document.createElement('p');
      p.className = 'muted-text';
      p.textContent = 'Section heading anchor.';
      body.appendChild(p);
    }
    card.appendChild(body);

    if (isEditing) {
      const edBox = document.createElement('div');
      edBox.className = 'clause-editor-box';
      const ta = document.createElement('textarea');
      ta.className = 'code-textarea';
      ta.value = cl.body_md || '';
      const row = document.createElement('div');
      row.className = 'form-actions-right';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-primary';
      saveBtn.textContent = 'Save Edit (Revert Clause to Proposal)';
      saveBtn.addEventListener('click', async () => {
        try {
          saveBtn.disabled = true;
          const res = await apiFetch('/api/workbench/adrs/clause/edit', {
            method: 'POST',
            body: { clause_id: cl.clause_id, body_md: ta.value },
          });
          state.lastDiff = res.document?.diff || '';
          state.editingClauseId = null;
          showToast(
            `Reverted clause to proposal; ${
              res.workflow?.blastRadius?.impactedAdrs?.length || 0
            } sibling ADR(s) in blast radius.`
          );
          await loadAdrList(false);
          await selectAdr(doc.adr_id);
        } catch (err) {
          showToast(err.message, true);
        } finally {
          saveBtn.disabled = false;
        }
      });
      row.appendChild(saveBtn);
      edBox.append(ta, row);
      card.appendChild(edBox);
    }

    if ((cl.bound_targets || []).length > 0 || (cl.required_modalities || []).length > 0) {
      const foot = document.createElement('div');
      foot.className = 'clause-targets';
      if ((cl.bound_targets || []).length > 0) {
        const tgt = document.createElement('span');
        tgt.className = 'mono-nums';
        tgt.textContent = `Targets: ${cl.bound_targets.slice(0, 8).join(', ')}`;
        foot.appendChild(tgt);
      }
      if ((cl.required_modalities || []).length > 0) {
        const mods = document.createElement('span');
        mods.textContent = `Modalities: ${cl.required_modalities.join(', ')}`;
        foot.appendChild(mods);
      }
      card.appendChild(foot);
    }

    const blast = cl.conflict_report || {};
    if ((blast.warnings || []).length > 0 || (blast.impactedAdrs || []).length > 0) {
      const warnBox = document.createElement('div');
      warnBox.className = 'clause-blast';
      const parts = [];
      if ((blast.impactedAdrs || []).length > 0) {
        parts.push(`Blast Radius: ADR-${blast.impactedAdrs.join(', ADR-')}`);
      }
      if ((blast.warnings || []).length > 0) {
        parts.push(blast.warnings.slice(0, 2).join(' | '));
      }
      warnBox.textContent = parts.join(' — ');
      card.appendChild(warnBox);
    }

    clauseList.appendChild(card);
  }

  $('trigger-count-label').textContent = `${triggers.length} trigger event(s)`;
  const trigContainer = $('trigger-events-container');
  if (triggers.length === 0) {
    const emptyTrig = document.createElement('p');
    emptyTrig.className = 'muted-text';
    emptyTrig.textContent = 'No clause trigger transitions recorded for this document yet.';
    trigContainer.replaceChildren(emptyTrig);
  } else {
    const clauseHeadingMap = new Map(
      clauses.map((c) => [c.clause_id, stripMarkdownPlain(c.heading_text || formatSectionKindLabel(c.section_kind))])
    );
    renderSimpleTable(
      trigContainer,
      ['clause_heading', 'trigger_kind', 'transition', 'status', 'result_summary', 'created_at'],
      triggers.map((t) => ({
        clause_heading: stripMarkdownPlain(
          t.clause_heading || clauseHeadingMap.get(t.clause_id) || formatHumanSlug(t.clause_id)
        ),
        trigger_kind: formatHumanSlug(t.trigger_kind, TRIGGER_KIND_LABELS),
        transition: `${formatHumanSlug(t.old_status || 'new')} -> ${formatHumanSlug(t.new_status)}`,
        status: formatHumanSlug(t.status, TRIGGER_KIND_LABELS),
        result_summary: t.result_summary || '',
        created_at: t.created_at,
      }))
    );
  }

  setDocMode(state.prefs.docMode || 'clauses');
}

async function handleApproveClause(clauseId, adrId) {
  try {
    const res = await apiFetch('/api/workbench/adrs/clause/approve', {
      method: 'POST',
      body: { clause_id: clauseId, adr_id: adrId, syncGit: false },
    });
    state.lastDiff = res.document?.diff || '';
    showToast(`Approved ${res.approvedCount} clause(s) and queued DBOS trigger workflow.`);
    await loadAdrList(false);
    if (adrId || res.adr_id) await selectAdr(adrId || res.adr_id);
  } catch (err) {
    showToast(err.message, true);
  }
}

/* ==================== SESSION STREAM & SQL WORKBENCH ==================== */
async function loadTimelineEvents() {
  const f = state.prefs.timelineFilters || {};
  const qs = new URLSearchParams();
  if (f.q) qs.set('q', f.q);
  if (f.visibility && f.visibility !== 'all') qs.set('visibility', f.visibility);
  if (f.author && f.author !== 'all') qs.set('author', f.author);
  if (f.event_type && f.event_type !== 'all') qs.set('event_type', f.event_type);
  if (f.sort) qs.set('sort', f.sort);

  const evRes = await apiFetch(`/api/workbench/session/events?${qs.toString()}`);
  state.timelineEvents = evRes.events || [];
  state.timelineAuthors = evRes.authors || [];

  const authorSelect = $('timeline-author-filter');
  const prevAuthor = authorSelect.value || 'all';
  authorSelect.replaceChildren(new Option('All Authors', 'all'));
  for (const a of state.timelineAuthors) {
    authorSelect.appendChild(new Option(a, a));
  }
  authorSelect.value = state.timelineAuthors.includes(prevAuthor) ? prevAuthor : 'all';

  renderTimelineEvents();
}

function renderTimelineEvents() {
  const list = $('timeline-events-list');
  list.replaceChildren();

  if (state.timelineEvents.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'inset-form';
    const p = document.createElement('p');
    p.className = 'muted-text';
    p.textContent = 'No matching session events found. Record a note or broaden your filters.';
    empty.appendChild(p);
    list.appendChild(empty);
    return;
  }

  for (const ev of state.timelineEvents) {
    const isExpanded = state.expandedEventIds.has(ev.event_id);
    const card = document.createElement('div');
    card.className = `timeline-card${isExpanded ? '' : ' is-collapsed'}`;

    const cleanTitleText = stripMarkdownPlain(cleanEventTitle(ev.title));
    const localTimeText = formatLocalTimestamp(ev.created_at);
    const authorLabel = String(ev.author_email || 'owner').split('@')[0];

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'timeline-card-toggle';
    toggle.setAttribute('aria-expanded', String(isExpanded));

    const rowLeft = document.createElement('div');
    rowLeft.className = 'timeline-row-left';

    const tSpan = document.createElement('span');
    tSpan.className = `timeline-type-tag ${statusClass(ev.event_type)}`;
    tSpan.textContent = formatHumanSlug(ev.event_type, EVENT_TYPE_LABELS);

    const title = document.createElement('h3');
    title.className = 'timeline-card-title';
    title.textContent = cleanTitleText;
    title.title = cleanTitleText;

    rowLeft.append(tSpan, title);

    const rowRight = document.createElement('div');
    rowRight.className = 'timeline-card-meta';
    rowRight.textContent = `${authorLabel} · ${ev.branch} · ${localTimeText}`;

    toggle.append(rowLeft, rowRight);
    toggle.addEventListener('click', () => {
      if (state.expandedEventIds.has(ev.event_id)) state.expandedEventIds.delete(ev.event_id);
      else state.expandedEventIds.add(ev.event_id);
      renderTimelineEvents();
    });
    card.appendChild(toggle);

    if (isExpanded) {
      const bodyWrap = document.createElement('div');
      bodyWrap.className = 'timeline-card-body';

      const fullTitle = document.createElement('div');
      fullTitle.className = 'timeline-card-full-title';
      appendInlineFormatted(fullTitle, cleanEventTitle(ev.title));
      bodyWrap.appendChild(fullTitle);

      if (ev.summary) {
        const sum = document.createElement('div');
        sum.className = 'timeline-card-summary md-prose';
        renderSafeMarkdown(sum, ev.summary);
        bodyWrap.appendChild(sum);
      }

      const files = Array.isArray(ev.files_changed) ? ev.files_changed : [];
      const seenChips = new Set();
      const chips = [];

      if (ev.adr_id) {
        const adrLabel = ev.adr_id === 'session' ? 'docs/session.md' : `ADR-${ev.adr_id}`;
        seenChips.add(adrLabel);
        if (ev.adr_id === 'session') seenChips.add('docs/session.md');
        const matchedAdr = state.adrs.find((d) => d.adr_id === ev.adr_id);
        if (matchedAdr?.file_path) seenChips.add(matchedAdr.file_path);
        chips.push({ label: adrLabel, adrId: ev.adr_id, filePath: null });
      }
      for (const f of files.slice(0, 8)) {
        if (!f || seenChips.has(f)) continue;
        seenChips.add(f);
        chips.push({ label: f, adrId: null, filePath: f });
      }

      if (chips.length > 0) {
        const linkRow = document.createElement('div');
        linkRow.className = 'timeline-file-links';
        for (const c of chips) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'file-link-btn';
          chip.textContent = c.label;
          chip.addEventListener('click', () => {
            if (c.adrId) {
              setActiveTab('adrs');
              selectAdr(c.adrId);
              return;
            }
            const match = state.adrs.find((d) => d.file_path === c.filePath);
            if (match) {
              setActiveTab('adrs');
              selectAdr(match.adr_id);
            } else {
              showToast(`Referenced path: ${c.filePath}`);
            }
          });
          linkRow.appendChild(chip);
        }
        bodyWrap.appendChild(linkRow);
      }

      const inset = document.createElement('div');
      inset.className = 'timeline-inset-box';
      const metaObj = ev.metadata || {};

      if (metaObj.userPrompt) {
        const pBlock = document.createElement('div');
        const pTitle = document.createElement('div');
        pTitle.className = 'inset-label is-prompt';
        pTitle.textContent = 'Prompt / Request';
        const pTxt = document.createElement('div');
        pTxt.className = 'inset-content md-prose';
        renderSafeMarkdown(pTxt, metaObj.userPrompt);
        pBlock.append(pTitle, pTxt);
        inset.appendChild(pBlock);
      }

      if (Array.isArray(metaObj.decisions) && metaObj.decisions.length > 0) {
        const dBlock = document.createElement('div');
        const dTitle = document.createElement('div');
        dTitle.className = 'inset-label is-decision';
        dTitle.textContent = 'Decisions';
        const ul = document.createElement('ul');
        ul.className = 'inset-content inset-decision-list';
        for (const d of metaObj.decisions) {
          const li = document.createElement('li');
          appendInlineFormatted(li, d);
          ul.appendChild(li);
        }
        dBlock.append(dTitle, ul);
        inset.appendChild(dBlock);
      }

      if (Array.isArray(metaObj.openQuestions) && metaObj.openQuestions.length > 0) {
        const qBlock = document.createElement('div');
        const qTitle = document.createElement('div');
        qTitle.className = 'inset-label is-question';
        qTitle.textContent = 'Open Questions';
        qBlock.appendChild(qTitle);

        for (const q of metaObj.openQuestions) {
          const oqRow = document.createElement('div');
          oqRow.className = 'oq-item';

          const qText = document.createElement('div');
          qText.className = 'inset-content';
          const qSt = document.createElement('span');
          qSt.className = `status-label ${statusClass(q.status)}`;
          qSt.textContent = `[${q.status}] `;
          qText.appendChild(qSt);
          appendInlineFormatted(qText, q.text);

          const qActs = document.createElement('div');
          qActs.className = 'oq-actions';
          if (q.status !== 'resolved') {
            const resBtn = document.createElement('button');
            resBtn.type = 'button';
            resBtn.className = 'btn btn-secondary btn-compact';
            resBtn.textContent = 'Resolve';
            resBtn.addEventListener('click', () => handleTriageQuestion(ev.event_id, q.id, 'resolve'));
            qActs.appendChild(resBtn);
          }
          if (q.status !== 'promoted') {
            const carryBtn = document.createElement('button');
            carryBtn.type = 'button';
            carryBtn.className = 'btn btn-ghost btn-compact';
            carryBtn.textContent = 'Carry Forward';
            carryBtn.addEventListener('click', () => handleTriageQuestion(ev.event_id, q.id, 'carry_forward'));
            qActs.appendChild(carryBtn);

            const proBtn = document.createElement('button');
            proBtn.type = 'button';
            proBtn.className = 'btn btn-primary btn-compact';
            proBtn.textContent = 'Promote to Draft ADR';
            proBtn.addEventListener('click', () => handleTriageQuestion(ev.event_id, q.id, 'promote'));
            qActs.appendChild(proBtn);
          }

          oqRow.append(qText, qActs);
          qBlock.appendChild(oqRow);
        }
        inset.appendChild(qBlock);
      }

      const footer = document.createElement('div');
      footer.className = 'timeline-inset-footer mono-nums';
      const evSpan = document.createElement('span');
      evSpan.textContent = `Event: ${ev.event_id}`;
      const wfSpan = document.createElement('span');
      wfSpan.textContent = `Workflow: ${ev.dbos_workflow_id || 'local'}`;
      const ckSpan = document.createElement('span');
      ckSpan.textContent = `DBOS Checkpointed: ${ev.dbos_workflow_id ? 'Yes' : 'Local'}`;
      footer.append(evSpan, wfSpan, ckSpan);
      inset.appendChild(footer);

      bodyWrap.appendChild(inset);
      card.appendChild(bodyWrap);
    }

    list.appendChild(card);
  }
}

async function handleTriageQuestion(eventId, questionId, action) {
  try {
    const res = await apiFetch('/api/workbench/session/questions/triage', {
      method: 'POST',
      body: { event_id: eventId, question_id: questionId, action },
    });
    showToast(
      res.promotedFile ? `Promoted question to proposed draft ${res.promotedFile}` : 'Updated open question status.'
    );
    await loadTimelineEvents();
    if (res.promotedFile) await loadAdrList(false);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function runSqlQuery() {
  const errBox = $('sql-error-box');
  errBox.classList.add('hidden');
  try {
    const sql = $('sql-editor').value;
    const limit = Number($('sql-limit-select').value || 200);
    const res = await apiFetch('/api/workbench/session/sql', {
      method: 'POST',
      body: { sql, limit },
    });
    state.sqlLastResult = res;
    state.sqlCatFilters = {};
    const presetPrefix = state.activeSqlPresetLabel || 'Custom SQL Query';
    $('sql-status-label').textContent = `${presetPrefix} · ${res.rowCount} row(s)`;
    renderSqlDynamicFilters();
    renderSqlTable();
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove('hidden');
  }
}

function renderSqlDynamicFilters() {
  const box = $('sql-dynamic-filters');
  box.replaceChildren();
  const res = state.sqlLastResult;
  if (!res || !res.rows || res.rows.length === 0) {
    box.classList.add('hidden');
    return;
  }

  const EXCLUDE_FILTER_COLS = new Set([
    'title',
    'summary',
    'result_summary',
    'heading_text',
    'heading',
    'error',
    'detail',
    'created_at',
    'updated_at',
    'duration_ms',
    'clause_id',
    'event_id',
    'dbos_workflow_id',
  ]);
  let hasFilter = false;
  for (const col of res.columns) {
    if (EXCLUDE_FILTER_COLS.has(String(col || '').toLowerCase())) continue;
    const label = formatHumanColumnLabel(col);
    const vals = Array.from(new Set(res.rows.map((r) => String(r[col] ?? '')).filter(Boolean)));
    if (vals.length >= 2 && vals.length <= 12) {
      hasFilter = true;
      const sel = document.createElement('select');
      sel.className = 'select-input compact-select';
      sel.setAttribute('aria-label', `Filter ${label}`);
      sel.appendChild(new Option(`${label}: All`, ''));
      for (const v of vals.sort()) {
        const displayVal =
          col === 'adr_type'
            ? formatHumanSlug(v, CATEGORY_LABELS)
            : col === 'section_kind'
              ? formatSectionKindLabel(v)
              : col === 'trigger_kind'
                ? formatHumanSlug(v, TRIGGER_KIND_LABELS)
                : col === 'event_type'
                  ? formatHumanSlug(v, EVENT_TYPE_LABELS)
                  : col === 'provider'
                    ? formatProviderName(v)
                    : ['status', 'old_status', 'new_status', 'visibility'].includes(col)
                      ? formatHumanSlug(v, TRIGGER_KIND_LABELS)
                      : v;
        sel.appendChild(new Option(displayVal.slice(0, 36), v));
      }
      sel.value = state.sqlCatFilters[col] || '';
      sel.addEventListener('change', () => {
        state.sqlCatFilters[col] = sel.value;
        renderSqlTable();
      });
      box.appendChild(sel);
    }
  }
  box.classList.toggle('hidden', !hasFilter);
}

function renderSqlTable() {
  const container = $('sql-result-container');
  const res = state.sqlLastResult;
  if (!res || !res.rows) {
    container.replaceChildren();
    return;
  }
  const filteredRows = res.rows.filter((r) => {
    for (const [col, val] of Object.entries(state.sqlCatFilters)) {
      if (val && String(r[col] ?? '') !== val) return false;
    }
    return true;
  });
  renderSimpleTable(container, res.columns, filteredRows, 'No matching rows returned.');
}

function formatReadableJsonValue(val) {
  if (Array.isArray(val)) {
    return val
      .map((v) => (v && typeof v === 'object' ? v.title || v.text || v.id || Object.values(v)[0] : String(v)))
      .filter(Boolean)
      .join(', ');
  }
  if (val && typeof val === 'object') {
    return Object.entries(val)
      .filter(([, v]) => v != null && v !== '' && (!Array.isArray(v) || v.length > 0))
      .slice(0, 5)
      .map(([k, v]) => `${formatHumanColumnLabel(k)}: ${Array.isArray(v) ? v.join(', ') : v}`)
      .join(' · ');
  }
  return String(val ?? '');
}

function isTimestampColumn(col, valStr) {
  const c = String(col || '').toLowerCase();
  if (/(created_at|updated_at|approved_at|last_failed_at|cooldown_until|cooldownuntil|time)$/.test(c)) {
    return Boolean(valStr);
  }
  return /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(valStr);
}

function renderSimpleTable(container, columns, rows, emptyMessage = 'No records available.') {
  container.replaceChildren();
  if (!rows || rows.length === 0) {
    const p = document.createElement('p');
    p.className = 'muted-text';
    p.textContent = emptyMessage;
    container.appendChild(p);
    return;
  }
  const table = document.createElement('table');
  table.className = 'data-table';
  const thead = document.createElement('thead');
  const hRow = document.createElement('tr');
  for (const col of columns) {
    const th = document.createElement('th');
    th.textContent = formatHumanColumnLabel(col);
    if (['runs', 'models', 'version', 'failCount', 'fail_count', 'duration_ms', 'context', 'sort_order'].includes(col)) {
      th.className = 'num-col';
    }
    hRow.appendChild(th);
  }
  thead.appendChild(hRow);

  const tbody = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const col of columns) {
      const td = document.createElement('td');
      const val = row[col];
      if (val instanceof Node) {
        td.appendChild(val);
      } else if (typeof val === 'boolean' || (col === 'ok' && (val === 0 || val === 1))) {
        const boolVal = Boolean(val);
        td.className = `status-cell status-label ${boolVal ? 'status-accepted' : 'status-danger'}`;
        td.textContent = boolVal ? 'Yes' : 'No';
      } else if (typeof val === 'number') {
        td.className = 'num-col';
        if (col === 'duration_ms' || col === 'ttft_ms') {
          td.textContent = formatDurationMs(val);
        } else if (col === 'outcome_score' || col === 'reward_score') {
          td.textContent = `${Math.round(val * 100)}%`;
        } else {
          td.textContent = formatCount(val);
        }
      } else if (val && typeof val === 'object') {
        const readable = formatReadableJsonValue(val);
        td.className = 'wrap-cell';
        td.textContent = readable || '—';
      } else {
        let str = val == null ? '' : String(val);
        if ((str.startsWith('{') && str.endsWith('}')) || (str.startsWith('[') && str.endsWith(']'))) {
          try {
            str = formatReadableJsonValue(JSON.parse(str));
          } catch {
            // Keep string as-is if not JSON
          }
        }
        if (!str) {
          td.className = 'muted-text';
          td.textContent = '—';
        } else if (isTimestampColumn(col, str)) {
          td.className = 'ts-cell';
          td.textContent = formatCompactTimestamp(str);
          td.title = formatLocalTimestamp(str);
        } else if (/^(ev-|wf-|trg-)/.test(str) && str.length > 16) {
          td.className = 'id-cell';
          td.textContent = `${str.slice(0, 12)}…`;
          td.title = str;
        } else if (['status', 'old_status', 'new_status', 'state', 'outcome', 'event_type'].includes(col)) {
          td.className = `status-cell status-label ${statusClass(str)}`;
          td.textContent = col === 'event_type' ? formatHumanSlug(str, EVENT_TYPE_LABELS) : formatHumanSlug(str, TRIGGER_KIND_LABELS);
        } else if (col === 'transition') {
          td.className = 'status-cell mono-nums';
          td.textContent = str;
        } else if (['trigger_kind', 'section_kind', 'adr_type', 'visibility', 'task_category', 'failure_category', 'finish_reason'].includes(col)) {
          td.className = 'id-cell';
          td.textContent =
            col === 'section_kind'
              ? formatSectionKindLabel(str)
              : col === 'adr_type'
                ? formatHumanSlug(str, CATEGORY_LABELS)
                : formatHumanSlug(str, TRIGGER_KIND_LABELS);
        } else {
          const cleaned = cleanEventTitle(str);
          if (['title', 'summary', 'result_summary', 'heading_text', 'heading', 'clause_heading', 'detail', 'error', 'lastError'].includes(col)) {
            td.className = 'wrap-cell';
          } else if (['adr_id', 'clause_id', 'author_email', 'provider', 'key_preview'].includes(col)) {
            td.className = 'id-cell';
          }
          td.textContent = cleaned.length > 160 ? `${cleaned.slice(0, 157)}…` : cleaned;
          if (cleaned.length > 160) td.title = cleaned;
        }
      }
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  container.appendChild(table);
}

/* ==================== MODEL & KEY TELEMETRY ==================== */
async function loadTelemetry() {
  const data = await apiFetch('/api/workbench/telemetry');
  state.telemetry = data;
  renderTelemetry();
}

function buildKeyActionButtons(k, activeCooldowns, inlineInputs) {
  const wrap = document.createElement('div');
  wrap.className = 'table-row-actions';
  const displayLabel = k.slotLabel || k.envName || k.slot;
  const isEditing = state.editingKeySlot === k.slot;

  if (isEditing && inlineInputs) {
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn btn-primary btn-compact';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', async () => {
      const nextLabel = inlineInputs.labelInput.value.trim();
      const nextSecret = inlineInputs.secretInput ? inlineInputs.secretInput.value.trim() : '';
      if (!nextLabel) {
        showToast('Key label is required.', true);
        return;
      }
      try {
        saveBtn.disabled = true;
        await apiFetch(`/api/workbench/keys/${encodeURIComponent(k.slot)}`, {
          method: 'PATCH',
          body: {
            provider: k.provider,
            slot_label: nextLabel,
            fingerprint: k.fingerprint || '',
            masked_preview: k.maskedPreview || '',
            ...(nextSecret ? { api_key: nextSecret } : {}),
          },
        });
        state.editingKeySlot = null;
        showToast(`Updated API key "${nextLabel}".`);
        await loadTelemetry();
      } catch (err) {
        showToast(err.message, true);
      } finally {
        saveBtn.disabled = false;
      }
    });
    wrap.appendChild(saveBtn);

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-ghost btn-compact';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => {
      state.editingKeySlot = null;
      renderTelemetry();
    });
    wrap.appendChild(cancelBtn);
    return wrap;
  }

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'btn btn-ghost btn-compact';
  editBtn.textContent = 'Edit';
  editBtn.addEventListener('click', () => {
    state.editingKeySlot = k.slot;
    renderTelemetry();
  });
  wrap.appendChild(editBtn);

  const isEnabled = k.enabled !== false;
  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'btn btn-secondary btn-compact';
  toggleBtn.textContent = isEnabled ? 'Disable' : 'Enable';
  toggleBtn.addEventListener('click', async () => {
    try {
      toggleBtn.disabled = true;
      await apiFetch(`/api/workbench/keys/${encodeURIComponent(k.slot)}`, {
        method: 'PATCH',
        body: {
          enabled: !isEnabled,
          provider: k.provider,
          slot_label: displayLabel,
          fingerprint: k.fingerprint || '',
          masked_preview: k.maskedPreview || '',
        },
      });
      showToast(`${isEnabled ? 'Disabled' : 'Enabled'} API key "${displayLabel}".`);
      await loadTelemetry();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      toggleBtn.disabled = false;
    }
  });
  wrap.appendChild(toggleBtn);

  const hasCooldown = activeCooldowns.some((c) => c.keySlot === k.slot || (k.legacySlot && c.keySlot === k.legacySlot));
  if (hasCooldown) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn btn-ghost btn-compact';
    clearBtn.textContent = 'Clear Cooldown';
    clearBtn.addEventListener('click', async () => {
      try {
        clearBtn.disabled = true;
        await apiFetch(`/api/workbench/keys/${encodeURIComponent(k.slot)}`, {
          method: 'PATCH',
          body: { action: 'clear_cooldown', legacySlot: k.legacySlot || '' },
        });
        showToast(`Cleared cooldowns for "${displayLabel}".`);
        await loadTelemetry();
      } catch (err) {
        showToast(err.message, true);
      } finally {
        clearBtn.disabled = false;
      }
    });
    wrap.appendChild(clearBtn);
  }

  if (k.source === 'managed') {
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger-ghost btn-compact';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      try {
        delBtn.disabled = true;
        await apiFetch(`/api/workbench/keys/${encodeURIComponent(k.slot)}`, {
          method: 'DELETE',
        });
        showToast(`Removed API key "${displayLabel}".`);
        await loadTelemetry();
      } catch (err) {
        showToast(err.message, true);
      } finally {
        delBtn.disabled = false;
      }
    });
    wrap.appendChild(delBtn);
  }

  return wrap;
}

function renderTelemetry() {
  const data = state.telemetry;
  if (!data) return;

  const { catalog = {}, telemetry = {} } = data;
  const activeCooldowns = telemetry.activeCooldowns || [];

  const allKeys = [
    ...(catalog.opencodeKeySlots || []).map((k) => ({
      provider: 'opencode',
      ...k,
      label: k.slotLabel || k.envName || k.slot,
      modelsForThisKey: k.freeModels || [],
      modelCount: (k.freeModels || []).length,
    })),
    ...(catalog.nvidiaKeySlots || []).map((k) => ({
      provider: 'nvidia',
      ...k,
      label: k.slotLabel || k.envName || k.slot,
      modelsForThisKey: k.chatModels || [],
      modelCount: (k.chatModels || []).length,
    })),
  ];

  const keyRows = allKeys.map((k) => {
    const stateSpan = document.createElement('span');
    stateSpan.className = `status-label ${k.enabled !== false ? 'status-accepted' : 'status-proposed'}`;
    stateSpan.textContent = k.enabled !== false ? 'Enabled' : 'Disabled';

    const healthText =
      k.enabled === false ? 'Paused' : k.ok ? 'Ready' : `Error: ${k.error || 'Unavailable'}`;

    const isEditing = state.editingKeySlot === k.slot;
    let labelCell = k.label;
    let inlineInputs = null;

    if (isEditing) {
      const editBox = document.createElement('div');
      editBox.className = 'key-inline-edit';
      const labelInput = document.createElement('input');
      labelInput.type = 'text';
      labelInput.className = 'text-input compact-input';
      labelInput.value = k.label;
      labelInput.placeholder = 'Account label';
      labelInput.setAttribute('aria-label', 'Edit account label');
      editBox.appendChild(labelInput);

      let secretInput = null;
      if (k.source === 'managed') {
        secretInput = document.createElement('input');
        secretInput.type = 'password';
        secretInput.className = 'text-input compact-input';
        secretInput.placeholder = 'New API key (optional)';
        secretInput.autocomplete = 'off';
        secretInput.setAttribute('aria-label', 'Rotate API key secret');
        editBox.appendChild(secretInput);
      }

      labelCell = editBox;
      inlineInputs = { labelInput, secretInput };
    }

    return {
      provider: formatProviderName(k.provider),
      label: labelCell,
      source: k.source === 'managed' ? 'Managed' : 'Environment',
      key_preview: k.maskedPreview || k.fingerprint || '—',
      state: stateSpan,
      health: healthText,
      models: k.modelCount,
      actions: buildKeyActionButtons(k, activeCooldowns, inlineInputs),
    };
  });

  renderSimpleTable(
    $('telemetry-keys-container'),
    ['provider', 'label', 'source', 'key_preview', 'state', 'health', 'models', 'actions'],
    keyRows,
    'No API keys configured yet. Add an OpenCode or NVIDIA NIM key above.'
  );

  // Sync API Key filter dropdown (one option per configured API key)
  const keyFilterSel = $('catalog-key-filter');
  const prevKeyVal = keyFilterSel.value || 'all';
  keyFilterSel.replaceChildren(new Option('All API Keys', 'all'));
  for (const k of allKeys) {
    keyFilterSel.appendChild(new Option(`${k.label} (${formatProviderName(k.provider)})`, k.slot));
  }
  const selectedKey = allKeys.some((k) => k.slot === prevKeyVal) ? prevKeyVal : 'all';
  keyFilterSel.value = selectedKey;

  const globalStatsMap = new Map((telemetry.modelStats || []).map((s) => [s.model, s]));
  const byKeyStatsMap = new Map(
    (telemetry.modelStatsByKey || []).map((s) => [`${s.keySlot}:${s.model}`, s])
  );

  const selectedKeyObj = selectedKey === 'all' ? null : allKeys.find((k) => k.slot === selectedKey) || null;
  const modelRows = [];

  const appendModelRow = (modelId, meta, statsObj) => {
    const inputs = meta?.modalities?.input || ['text'];
    const runs = statsObj?.runs ?? 0;
    modelRows.push({
      model: modelId,
      modalities: inputs.join(', '),
      context: meta?.contextLimit ? formatCount(meta.contextLimit) : '—',
      runs,
      success_rate: statsObj?.successRate != null ? `${Math.round(statsObj.successRate * 100)}%` : '—',
      avg_latency_ms: formatDurationMs(statsObj?.avgDurationMs),
    });
  };

  if (selectedKeyObj) {
    const resolveKeyStats = (id) =>
      byKeyStatsMap.get(`${selectedKeyObj.slot}:${id}`) ||
      (selectedKeyObj.legacySlot ? byKeyStatsMap.get(`${selectedKeyObj.legacySlot}:${id}`) : null);

    if (selectedKeyObj.provider === 'opencode') {
      const list =
        selectedKeyObj.modelsForThisKey.length > 0
          ? selectedKeyObj.modelsForThisKey
          : selectedKeyObj.enabled === false
            ? []
            : catalog.freeOpenCodeModels || [];
      for (const id of list) {
        appendModelRow(id, catalog.freeOpenCodeMetadata?.[id], resolveKeyStats(id));
      }
    } else {
      const list =
        selectedKeyObj.modelsForThisKey.length > 0
          ? selectedKeyObj.modelsForThisKey
          : selectedKeyObj.enabled === false
            ? []
            : catalog.liveNvidiaChatModels || [];
      for (const id of list) {
        appendModelRow(id, catalog.nvidiaModelMetadata?.[id], resolveKeyStats(id));
      }
    }
  } else {
    for (const id of catalog.freeOpenCodeModels || []) {
      appendModelRow(id, catalog.freeOpenCodeMetadata?.[id], globalStatsMap.get(id));
    }
    for (const id of catalog.liveNvidiaChatModels || []) {
      appendModelRow(id, catalog.nvidiaModelMetadata?.[id], globalStatsMap.get(id));
    }
  }

  renderSimpleTable(
    $('telemetry-catalog-container'),
    ['model', 'modalities', 'context', 'runs', 'success_rate', 'avg_latency_ms'],
    modelRows,
    'No models available for the selected API key.'
  );

  // Active Cooldowns & Recent Attempts
  const coolContainer = $('telemetry-cooldowns-container');
  if (activeCooldowns.length > 0) {
    const coolRows = activeCooldowns.map((c) => ({
      provider: formatProviderName(c.provider),
      key_label: c.keyLabel || c.keySlot,
      model: c.model,
      kind: formatSectionKindLabel(c.kind || 'cooldown'),
      failCount: c.failCount,
      cooldownUntil: c.cooldownUntilIso,
      lastError: c.lastError,
    }));
    renderSimpleTable(
      coolContainer,
      ['provider', 'key_label', 'model', 'kind', 'failCount', 'cooldownUntil', 'lastError'],
      coolRows
    );
  } else {
    const recent = (telemetry.recentRuns || [])
      .slice(-15)
      .reverse()
      .map((r) => {
        const spanParts = [];
        if (r.taskCategory && r.taskCategory !== 'general') {
          spanParts.push(formatHumanSlug(r.taskCategory));
        }
        if (r.ttftMs != null) spanParts.push(`TTFT ${formatDurationMs(r.ttftMs)}`);
        if (r.totalTokens != null) spanParts.push(`${formatCount(r.totalTokens)} tok`);
        if (r.outcomeScore != null) spanParts.push(`Quality ${Math.round(r.outcomeScore * 100)}%`);
        const detailText = r.error
          ? r.error
          : spanParts.length > 0
            ? spanParts.join(' · ')
            : 'Completed';
        return {
          time: r.ts,
          provider: formatProviderName(r.provider),
          key_label: r.keyLabel || r.keySlot,
          model: r.model,
          outcome: r.ok ? 'Succeeded' : formatHumanSlug(r.failureCategory || 'failed'),
          duration_ms: r.durationMs,
          detail: detailText,
        };
      });
    renderSimpleTable(
      coolContainer,
      ['time', 'provider', 'key_label', 'model', 'outcome', 'duration_ms', 'detail'],
      recent,
      'No active rate-limit cooldowns or recorded model attempts yet.'
    );
  }
}

/* ==================== AUTH & INITIALIZATION ==================== */
async function bootstrapAuth() {
  $('boot-loading').classList.remove('hidden');
  try {
    const status = await apiFetch('/api/workbench/auth/status');
    state.authStatus = status;
    $('boot-loading').classList.add('hidden');

    if (status.authenticated) {
      $('auth-gate').classList.add('hidden');
      $('app-shell').classList.remove('hidden');
      await hydrateWorkspace();
      return;
    }

    $('app-shell').classList.add('hidden');
    $('auth-gate').classList.remove('hidden');
    $('auth-error').classList.add('hidden');

    if (status.setupRequired) {
      $('auth-heading').textContent = 'Claim ExoFlow Workbench';
      $('auth-description').textContent =
        'No passcode is configured yet. Claim this workspace by setting a passcode (8+ characters).';
      $('auth-confirm-row').classList.remove('hidden');
      $('auth-submit-btn').textContent = 'Claim & Enter Workbench';
    } else {
      $('auth-heading').textContent = 'Unlock Workbench';
      $('auth-description').textContent =
        status.claimedBy
          ? `Workspace claimed by ${status.claimedBy}. Enter your passcode to continue.`
          : 'Enter your operator passcode to unlock the Workbench.';
      $('auth-confirm-row').classList.add('hidden');
      $('auth-submit-btn').textContent = 'Unlock Workbench';
    }
  } catch (err) {
    $('boot-loading').classList.add('hidden');
    $('auth-gate').classList.remove('hidden');
    $('auth-error').textContent = err.message;
    $('auth-error').classList.remove('hidden');
  }
}

async function hydrateWorkspace() {
  try {
    const prefsRes = await apiFetch('/api/workbench/prefs');
    if (prefsRes.prefs && typeof prefsRes.prefs === 'object') {
      state.prefs = {
        ...state.prefs,
        ...prefsRes.prefs,
        panelOpen: { ...state.prefs.panelOpen, ...(prefsRes.prefs.panelOpen || {}) },
        timelineFilters: { ...state.prefs.timelineFilters, ...(prefsRes.prefs.timelineFilters || {}) },
      };
    }
  } catch {
    // Use default preferences if DB prefs empty
  }

  applySidebarWidth(state.prefs.sidebarWidth || 296);
  applyAllPanelStates();

  const tf = state.prefs.timelineFilters || {};
  $('timeline-search-input').value = tf.q || '';
  $('timeline-visibility-filter').value = tf.visibility || 'all';
  $('timeline-type-filter').value = tf.event_type || 'all';
  $('timeline-sort-filter').value = tf.sort || 'newest';

  await loadAdrList();
  if (!state.userSelectedTab) {
    setActiveTab(state.prefs.activeTab || 'adrs');
  }
}

function syncSqlPresetButtons() {
  document.querySelectorAll('[data-sql-preset]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.sqlPreset === state.activeSqlPresetKey);
  });
}

function bindEvents() {
  bindUniformInfoPanels();
  bindSidebarResizer();
  syncSqlPresetButtons();

  $('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('auth-error');
    errEl.classList.add('hidden');
    const passcode = $('auth-passcode').value;
    const actor = $('auth-actor').value.trim() || 'owner';

    try {
      let res;
      if (state.authStatus?.setupRequired) {
        const confirm = $('auth-passcode-confirm').value;
        if (passcode !== confirm) {
          throw new Error('Passcodes do not match.');
        }
        res = await apiFetch('/api/workbench/auth/claim', {
          method: 'POST',
          body: { passcode, actor },
        });
      } else {
        res = await apiFetch('/api/workbench/auth/unlock', {
          method: 'POST',
          body: { passcode, actor },
        });
      }
      state.token = res.token;
      sessionStorage.setItem(TOKEN_STORAGE_KEY, res.token);
      $('auth-passcode').value = '';
      $('auth-passcode-confirm').value = '';
      await bootstrapAuth();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  const homeLink = $('brand-home-link');
  if (homeLink) {
    homeLink.addEventListener('click', (e) => {
      e.preventDefault();
      setActiveTab('adrs', { manual: true });
    });
  }

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => setActiveTab(btn.dataset.tab, { manual: true }));
  });

  $('adr-search-input').addEventListener('input', (e) => {
    state.adrSearch = e.target.value;
    renderAdrTree();
  });

  document.querySelectorAll('[data-adr-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.prefs.adrStatusFilter = btn.dataset.adrStatus;
      savePrefsDebounced();
      renderAdrTree();
    });
  });

  document.querySelectorAll('[data-doc-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setDocMode(btn.dataset.docMode));
  });

  $('btn-approve-doc').addEventListener('click', () => {
    const id = state.currentAdrDetail?.document?.adr_id;
    if (id) handleApproveClause(null, id);
  });

  $('btn-save-raw-md').addEventListener('click', async () => {
    const doc = state.currentAdrDetail?.document;
    if (!doc) return;
    try {
      $('btn-save-raw-md').disabled = true;
      const res = await apiFetch('/api/workbench/adrs/doc/save', {
        method: 'POST',
        body: { adr_id: doc.adr_id, raw_md: $('raw-md-textarea').value },
      });
      state.lastDiff = res.diff || '';
      const rev = res.revertedClauses || [];
      showToast(
        rev.length > 0
          ? `Saved ${doc.file_path}; reverted modified clauses (${rev.join(', ')}) to proposal.`
          : `Saved ${doc.file_path}.`
      );
      await loadAdrList(false);
      await selectAdr(doc.adr_id);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      $('btn-save-raw-md').disabled = false;
    }
  });

  // Record Note form controls
  $('btn-toggle-record-event').addEventListener('click', () => {
    const form = $('record-event-form');
    const panel = form.closest('.info-panel');
    if (panel?.classList.contains('is-collapsed')) {
      toggleInfoPanel(panel);
    }
    form.classList.toggle('hidden');
  });
  $('btn-cancel-record-event').addEventListener('click', () => {
    $('record-event-form').classList.add('hidden');
  });

  $('record-event-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const qs = $('ev-open-questions')
      .value.split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await apiFetch('/api/workbench/session/events', {
        method: 'POST',
        body: {
          event_type: $('ev-type').value,
          visibility: $('ev-visibility').value,
          title: $('ev-title').value.trim(),
          summary: $('ev-summary').value.trim(),
          adr_id: $('ev-adr-id').value.trim() || null,
          metadata: { openQuestions: qs },
        },
      });
      $('record-event-form').reset();
      $('record-event-form').classList.add('hidden');
      showToast('Session note saved to DBOS.');
      await loadTimelineEvents();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  const syncTimelineFilters = () => {
    state.prefs.timelineFilters = {
      q: $('timeline-search-input').value.trim(),
      visibility: $('timeline-visibility-filter').value,
      author: $('timeline-author-filter').value,
      event_type: $('timeline-type-filter').value,
      sort: $('timeline-sort-filter').value,
    };
    savePrefsDebounced();
    loadTimelineEvents();
  };

  $('timeline-search-input').addEventListener('input', () => {
    clearTimeout(syncTimelineFilters._t);
    syncTimelineFilters._t = setTimeout(syncTimelineFilters, 280);
  });
  ['timeline-visibility-filter', 'timeline-author-filter', 'timeline-type-filter', 'timeline-sort-filter'].forEach((id) => {
    $(id).addEventListener('change', syncTimelineFilters);
  });
  $('btn-timeline-refresh').addEventListener('click', loadTimelineEvents);

  // SQL Workbench controls
  document.querySelectorAll('[data-sql-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const presetKey = btn.dataset.sqlPreset || 'events';
      state.activeSqlPresetKey = presetKey;
      state.activeSqlPresetLabel = btn.textContent.trim() || SQL_PRESET_LABELS[presetKey] || 'SQL Preset';
      syncSqlPresetButtons();
      $('sql-editor').value = SQL_PRESETS[presetKey] || SQL_PRESETS.events;
      runSqlQuery();
    });
  });

  $('sql-editor').addEventListener('input', () => {
    if (state.activeSqlPresetKey) {
      state.activeSqlPresetKey = '';
      state.activeSqlPresetLabel = 'Custom SQL Query';
      syncSqlPresetButtons();
    }
  });

  $('btn-run-sql').addEventListener('click', runSqlQuery);

  // Telemetry & Key Management controls
  $('add-key-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('btn-add-key');
    const keyLabel = $('key-label-input').value.trim();
    try {
      btn.disabled = true;
      await apiFetch('/api/workbench/keys', {
        method: 'POST',
        body: {
          provider: $('key-provider-select').value,
          label: keyLabel,
          api_key: $('key-secret-input').value.trim(),
        },
      });
      $('add-key-form').reset();
      showToast(`Added API key "${keyLabel}" and updated model catalog.`);
      await loadTelemetry();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  $('catalog-key-filter').addEventListener('change', renderTelemetry);
}

bindEvents();
bootstrapAuth();
