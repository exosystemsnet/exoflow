import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
import pathlib
import re
import sqlite3
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone

SCRIPTS_DIR = pathlib.Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from madr_parser import compute_unified_diff, parse_markdown_document, serialize_adr_markdown
from sql_guard import validate_readonly_sql

from dbos import DBOS, DBOSConfig
import psycopg
from psycopg.rows import dict_row

ROOT_DIR = pathlib.Path(os.environ.get("EXOFLOW_ROOT_DIR", os.getcwd())).resolve()
DOCS_DIR = (ROOT_DIR / "docs").resolve()
ADR_DIR = (DOCS_DIR / "adr").resolve()
SESSION_MD_PATH = (DOCS_DIR / "session.md").resolve()
GLOSSARY_MD_PATH = (DOCS_DIR / "glossary.md").resolve()

WORKER_HOST = os.environ.get("EXOFLOW_DBOS_HOST", "127.0.0.1")
WORKER_PORT = int(os.environ.get("EXOFLOW_DBOS_PORT", "3177"))
WORKER_TOKEN = os.environ.get("EXOFLOW_WORKER_TOKEN", "")

SQLITE_DIR = pathlib.Path(os.environ.get("EXOFLOW_DBOS_DIR", "/tmp/exoflow-dbos"))
SQLITE_PATH = SQLITE_DIR / "exoflow.sqlite"
DBOS_SQLITE_SYS_PATH = SQLITE_DIR / "dbos_sys.sqlite"

SQLITE_LOCK = threading.RLock()
DB_ENGINE = None  # "postgres" | "sqlite"
POSTGRES_DSN = None
NEON_INFO = {"engine": "sqlite", "database": "exoflow.sqlite", "projectId": None, "branchId": None, "error": None}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_doc_path(rel_path: str) -> pathlib.Path:
    if not isinstance(rel_path, str) or not rel_path.strip():
        raise ValueError("Document path is required")
    candidate = (ROOT_DIR / rel_path.strip().lstrip("/")).resolve()
    if candidate != SESSION_MD_PATH and not str(candidate).startswith(str(DOCS_DIR) + os.sep):
        raise ValueError("Path escapes docs/ boundary")
    return candidate


def _http_json(url: str, headers: dict, method: str = "GET", payload: dict | None = None, timeout: int = 12):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req_headers = {"User-Agent": "ExoFlow-DBOS/1.0", **headers}
    if data is None:
        req_headers.pop("Content-Type", None)
    req = urllib.request.Request(url, data=data, method=method, headers=req_headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        err_body = ""
        try:
            err_body = exc.read().decode("utf-8", errors="replace").strip()
        except Exception:
            pass
        raise RuntimeError(f"HTTP {exc.code} on {urllib.parse.urlparse(url).path}: {err_body or exc.reason}") from exc


def _extract_db_name(dsn: str) -> str:
    parsed = urllib.parse.urlparse(dsn)
    return parsed.path.lstrip("/").split("/")[0].lower()


def _replace_dsn_dbname(dsn: str, new_dbname: str) -> str:
    parsed = urllib.parse.urlparse(dsn)
    new_path = f"/{new_dbname}"
    updated = parsed._replace(path=new_path)
    out = urllib.parse.urlunparse(updated)
    if "sslmode=" not in out:
        sep = "&" if "?" in out else "?"
        out = f"{out}{sep}sslmode=require"
    return out


def _verify_exoflow_pg(uri: str, source: str, extra: dict | None = None) -> str:
    if not uri or _extract_db_name(uri) != "exoflow":
        raise RuntimeError("Postgres DSN did not resolve strictly to database 'exoflow'")
    if "sslmode=" not in uri:
        sep = "&" if "?" in uri else "?"
        uri = f"{uri}{sep}sslmode=require"
    with psycopg.connect(uri, connect_timeout=8) as test_conn:
        with test_conn.cursor() as cur:
            cur.execute("SELECT current_database()")
            dbname = cur.fetchone()[0]
            if dbname != "exoflow":
                raise RuntimeError(f"Connected to wrong database: {dbname}")
    NEON_INFO.update({
        "engine": "postgres",
        "database": "exoflow",
        "source": source,
        "error": None,
        **(extra or {}),
    })
    return uri


def _boot_log(msg: str):
    try:
        SQLITE_DIR.mkdir(parents=True, exist_ok=True)
        with open(SQLITE_DIR / "boot.log", "a", encoding="utf-8") as fh:
            fh.write(f"[{utc_now_iso()}] {msg}\n")
    except Exception:
        pass


def _ensure_pg_exoflow_dsn() -> str | None:
    explicit = (os.environ.get("EXOFLOW_DATABASE_URL") or "").strip()
    if explicit:
        db_name = _extract_db_name(explicit)
        if db_name != "exoflow":
            raise RuntimeError(f"EXOFLOW_DATABASE_URL must target database 'exoflow', got '{db_name}'")
        return _verify_exoflow_pg(explicit, "EXOFLOW_DATABASE_URL")

    neon_errors = []
    admin_url = (os.environ.get("DATABASE_URL_UNPOOLED") or os.environ.get("DATABASE_URL") or "").strip()
    if admin_url:
        try:
            direct_uri = _replace_dsn_dbname(admin_url, "exoflow")
            return _verify_exoflow_pg(direct_uri, "DATABASE_URL->exoflow(direct)")
        except Exception as exc:
            neon_errors.append(f"direct exoflow check: {type(exc).__name__}")

    neon_key = (os.environ.get("NEON_API_KEY") or "").strip()
    if neon_key:
        headers = {
            "Authorization": f"Bearer {neon_key}",
            "Accept": "application/json",
            "Content-Type": "application/json",
        }
        try:
            projects = []
            try:
                projects_res = _http_json("https://console.neon.tech/api/v2/projects", headers)
                projects = projects_res.get("projects") or []
            except Exception as proj_exc:
                orgs_res = _http_json("https://console.neon.tech/api/v2/users/me/organizations", headers)
                orgs = orgs_res.get("organizations") or []
                for org in orgs:
                    oid = org.get("id")
                    if oid:
                        res = _http_json(
                            f"https://console.neon.tech/api/v2/projects?org_id={urllib.parse.quote(oid)}",
                            headers,
                        )
                        projects.extend(res.get("projects") or [])
                if not projects:
                    raise proj_exc

            if not projects:
                raise RuntimeError("No Neon projects returned for NEON_API_KEY")

            target_host = ""
            base_db_url = (os.environ.get("DATABASE_URL") or "").strip()
            if base_db_url:
                target_host = urllib.parse.urlparse(base_db_url).hostname or ""

            chosen_project = projects[0]
            if target_host:
                for p in projects:
                    if p.get("id") and p["id"] in target_host:
                        chosen_project = p
                        break

            project_id = chosen_project["id"]
            branches_res = _http_json(f"https://console.neon.tech/api/v2/projects/{project_id}/branches", headers)
            branches = branches_res.get("branches") or []
            branch = next((b for b in branches if b.get("primary") or b.get("default")), branches[0] if branches else None)
            if not branch:
                raise RuntimeError(f"No branch found in Neon project {project_id}")
            branch_id = branch["id"]

            dbs_res = _http_json(f"https://console.neon.tech/api/v2/projects/{project_id}/branches/{branch_id}/databases", headers)
            dbs = dbs_res.get("databases") or []
            exoflow_db = next((d for d in dbs if d.get("name") == "exoflow"), None)

            roles_res = _http_json(f"https://console.neon.tech/api/v2/projects/{project_id}/branches/{branch_id}/roles", headers)
            roles = roles_res.get("roles") or []
            owner_name = (
                (exoflow_db or {}).get("owner_name")
                or (dbs[0].get("owner_name") if dbs else None)
                or (roles[0].get("name") if roles else None)
                or "neondb_owner"
            )

            if not exoflow_db:
                _http_json(
                    f"https://console.neon.tech/api/v2/projects/{project_id}/branches/{branch_id}/databases",
                    headers,
                    method="POST",
                    payload={"database": {"name": "exoflow", "owner_name": owner_name}},
                )

            uri_url = (
                f"https://console.neon.tech/api/v2/projects/{project_id}/connection_uri"
                f"?branch_id={urllib.parse.quote(branch_id)}&database_name=exoflow&role_name={urllib.parse.quote(owner_name)}&pooled=false"
            )
            uri_res = _http_json(uri_url, headers)
            uri = (uri_res.get("uri") or "").strip()
            return _verify_exoflow_pg(uri, "NEON_API_KEY", {"projectId": project_id, "branchId": branch_id})
        except Exception as exc:
            neon_errors.append(str(exc))

    if admin_url:
        try:
            with psycopg.connect(admin_url, autocommit=True, connect_timeout=8) as admin_conn:
                with admin_conn.cursor() as cur:
                    cur.execute("SELECT 1 FROM pg_database WHERE datname = 'exoflow'")
                    if not cur.fetchone():
                        cur.execute("CREATE DATABASE exoflow")
            exoflow_uri = _replace_dsn_dbname(admin_url, "exoflow")
            return _verify_exoflow_pg(exoflow_uri, "DATABASE_URL->exoflow")
        except Exception as exc:
            neon_errors.append(f"DATABASE_URL fallback: {exc}")

    if neon_errors:
        NEON_INFO["error"] = " | ".join(neon_errors)
    return None


def _to_sqlalchemy_url(pg_dsn: str) -> str:
    if pg_dsn.startswith("postgres://"):
        return "postgresql+psycopg://" + pg_dsn[len("postgres://"):]
    if pg_dsn.startswith("postgresql://"):
        return "postgresql+psycopg://" + pg_dsn[len("postgresql://"):]
    return pg_dsn


def _get_sqlite_conn(readonly: bool = False):
    SQLITE_DIR.mkdir(parents=True, exist_ok=True)
    if readonly:
        conn = sqlite3.connect(f"file:{SQLITE_PATH}?mode=ro", uri=True, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA query_only = ON;")
        return conn
    conn = sqlite3.connect(str(SQLITE_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def _init_schema():
    if DB_ENGINE == "postgres":
        with psycopg.connect(POSTGRES_DSN, autocommit=True) as conn:
            with conn.cursor() as cur:
                cur.execute("""
                CREATE TABLE IF NOT EXISTS workbench_auth (
                    id INTEGER PRIMARY KEY DEFAULT 1,
                    password_hash TEXT NOT NULL,
                    claimed_by TEXT NOT NULL,
                    claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS workbench_sessions (
                    token_hash TEXT PRIMARY KEY,
                    actor TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    expires_at TIMESTAMPTZ NOT NULL
                );
                CREATE TABLE IF NOT EXISTS ui_preferences (
                    actor TEXT PRIMARY KEY,
                    prefs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS agents_md (
                    project_id TEXT PRIMARY KEY,
                    content_md TEXT NOT NULL,
                    updated_by TEXT NOT NULL,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS adr_documents (
                    adr_id TEXT PRIMARY KEY,
                    file_path TEXT UNIQUE NOT NULL,
                    slug TEXT NOT NULL,
                    parent_adr_id TEXT,
                    title TEXT NOT NULL,
                    status TEXT NOT NULL,
                    adr_type TEXT NOT NULL DEFAULT 'architecture',
                    tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
                    raw_sha256 TEXT NOT NULL,
                    raw_md TEXT NOT NULL,
                    version INTEGER NOT NULL DEFAULT 1,
                    git_sha TEXT DEFAULT '',
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS adr_clauses (
                    clause_id TEXT PRIMARY KEY,
                    adr_id TEXT NOT NULL REFERENCES adr_documents(adr_id) ON DELETE CASCADE,
                    section_kind TEXT NOT NULL,
                    heading TEXT NOT NULL DEFAULT '',
                    heading_text TEXT NOT NULL DEFAULT '',
                    kind TEXT NOT NULL DEFAULT 'content',
                    heading_level INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL,
                    body_md TEXT NOT NULL,
                    status TEXT NOT NULL,
                    bound_targets_json JSONB NOT NULL DEFAULT '[]'::jsonb,
                    required_modalities_json JSONB NOT NULL DEFAULT '[]'::jsonb,
                    content_sha256 TEXT NOT NULL,
                    conflict_report_json JSONB NOT NULL DEFAULT '{}'::jsonb,
                    approved_by TEXT,
                    approved_at TIMESTAMPTZ,
                    version INTEGER NOT NULL DEFAULT 1,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS adr_clause_links (
                    from_clause_id TEXT NOT NULL,
                    to_clause_id TEXT NOT NULL,
                    rel_type TEXT NOT NULL CHECK (rel_type IN ('DEPENDS_ON', 'CONFLICTS_WITH', 'VERIFIES', 'SUPERSEDES')),
                    rationale TEXT NOT NULL DEFAULT '',
                    PRIMARY KEY (from_clause_id, to_clause_id, rel_type)
                );
                CREATE TABLE IF NOT EXISTS adr_trigger_events (
                    event_id TEXT PRIMARY KEY,
                    clause_id TEXT NOT NULL,
                    adr_id TEXT NOT NULL,
                    old_status TEXT,
                    new_status TEXT NOT NULL,
                    old_sha TEXT,
                    new_sha TEXT NOT NULL,
                    trigger_kind TEXT NOT NULL,
                    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
                    dbos_workflow_id TEXT,
                    status TEXT NOT NULL DEFAULT 'recorded',
                    result_summary TEXT DEFAULT '',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS session_events (
                    event_id TEXT PRIMARY KEY,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    repo_id TEXT NOT NULL DEFAULT 'exosystemsnet/exoflow',
                    branch TEXT NOT NULL DEFAULT 'main',
                    visibility TEXT NOT NULL DEFAULT 'shared',
                    author_email TEXT NOT NULL DEFAULT 'exosystemsnet@gmail.com',
                    event_type TEXT NOT NULL,
                    title TEXT NOT NULL,
                    summary TEXT NOT NULL DEFAULT '',
                    files_changed_json JSONB NOT NULL DEFAULT '[]'::jsonb,
                    adr_id TEXT,
                    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
                    dbos_workflow_id TEXT,
                    search_tsv TSVECTOR GENERATED ALWAYS AS (
                        to_tsvector('english',
                            COALESCE(title, '') || ' ' ||
                            COALESCE(summary, '') || ' ' ||
                            COALESCE(adr_id, '') || ' ' ||
                            COALESCE(files_changed_json::text, '') || ' ' ||
                            COALESCE(metadata_json::text, '')
                        )
                    ) STORED
                );
                CREATE TABLE IF NOT EXISTS provider_key_slots (
                    slot_id TEXT PRIMARY KEY,
                    provider TEXT NOT NULL CHECK (provider IN ('opencode', 'nvidia')),
                    slot_label TEXT NOT NULL,
                    encrypted_key TEXT NOT NULL DEFAULT '',
                    fingerprint TEXT NOT NULL DEFAULT '',
                    masked_preview TEXT NOT NULL DEFAULT '',
                    source TEXT NOT NULL DEFAULT 'managed' CHECK (source IN ('managed', 'env')),
                    enabled BOOLEAN NOT NULL DEFAULT TRUE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS inference_runs (
                    run_id TEXT PRIMARY KEY,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    provider TEXT NOT NULL,
                    key_slot TEXT NOT NULL,
                    key_label TEXT NOT NULL DEFAULT '',
                    model TEXT NOT NULL,
                    ok BOOLEAN NOT NULL,
                    duration_ms INTEGER NOT NULL DEFAULT 0,
                    exit_code INTEGER,
                    error TEXT NOT NULL DEFAULT '',
                    trace_id TEXT NOT NULL DEFAULT '',
                    parent_span_id TEXT NOT NULL DEFAULT '',
                    span_id TEXT NOT NULL DEFAULT '',
                    task_category TEXT NOT NULL DEFAULT 'general',
                    ttft_ms INTEGER,
                    input_tokens INTEGER,
                    output_tokens INTEGER,
                    reasoning_tokens INTEGER,
                    cached_tokens INTEGER,
                    tool_steps INTEGER NOT NULL DEFAULT 0,
                    finish_reason TEXT NOT NULL DEFAULT '',
                    failure_category TEXT NOT NULL DEFAULT '',
                    outcome_score DOUBLE PRECISION,
                    spans_json JSONB NOT NULL DEFAULT '[]'::jsonb
                );
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS trace_id TEXT NOT NULL DEFAULT '';
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS parent_span_id TEXT NOT NULL DEFAULT '';
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS span_id TEXT NOT NULL DEFAULT '';
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS task_category TEXT NOT NULL DEFAULT 'general';
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS ttft_ms INTEGER;
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS input_tokens INTEGER;
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS output_tokens INTEGER;
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS reasoning_tokens INTEGER;
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS cached_tokens INTEGER;
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS tool_steps INTEGER NOT NULL DEFAULT 0;
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS finish_reason TEXT NOT NULL DEFAULT '';
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS failure_category TEXT NOT NULL DEFAULT '';
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS outcome_score DOUBLE PRECISION;
                ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS spans_json JSONB NOT NULL DEFAULT '[]'::jsonb;
                CREATE TABLE IF NOT EXISTS inference_outcomes (
                    outcome_id TEXT PRIMARY KEY,
                    run_id TEXT NOT NULL,
                    trace_id TEXT NOT NULL DEFAULT '',
                    source TEXT NOT NULL DEFAULT 'verifier',
                    verdict TEXT NOT NULL DEFAULT 'pass',
                    reward_score DOUBLE PRECISION NOT NULL DEFAULT 1.0,
                    reviewer_model TEXT NOT NULL DEFAULT '',
                    delta_notes TEXT NOT NULL DEFAULT '',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS inference_cooldowns (
                    cooldown_key TEXT PRIMARY KEY,
                    provider TEXT NOT NULL,
                    key_slot TEXT NOT NULL,
                    key_label TEXT NOT NULL DEFAULT '',
                    model TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    deprecated BOOLEAN NOT NULL DEFAULT FALSE,
                    fail_count INTEGER NOT NULL DEFAULT 1,
                    last_error TEXT NOT NULL DEFAULT '',
                    last_failed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    cooldown_until_ms BIGINT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_session_events_tsv ON session_events USING GIN (search_tsv);
                CREATE INDEX IF NOT EXISTS idx_session_events_created ON session_events (created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_adr_clauses_adr ON adr_clauses (adr_id, sort_order);
                CREATE INDEX IF NOT EXISTS idx_inference_runs_created ON inference_runs (created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_inference_runs_trace ON inference_runs (trace_id);
                CREATE INDEX IF NOT EXISTS idx_inference_outcomes_run ON inference_outcomes (run_id, created_at DESC);

                CREATE OR REPLACE FUNCTION exoflow_adr_clause_notify() RETURNS TRIGGER AS $$
                DECLARE
                    v_event_id TEXT;
                    v_kind TEXT;
                BEGIN
                    IF TG_OP = 'INSERT' THEN
                        RETURN NEW;
                    END IF;
                    IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.content_sha256 IS NOT DISTINCT FROM OLD.content_sha256 THEN
                        RETURN NEW;
                    END IF;
                    v_event_id := 'trg-' || replace(gen_random_uuid()::text, '-', '');
                    IF NEW.status = 'proposed' AND OLD.status = 'accepted' THEN
                        v_kind := 'revert_to_proposal';
                    ELSIF NEW.status = 'accepted' THEN
                        v_kind := 'clause_approved';
                    ELSE
                        v_kind := 'clause_updated';
                    END IF;
                    INSERT INTO adr_trigger_events (
                        event_id, clause_id, adr_id, old_status, new_status, old_sha, new_sha,
                        trigger_kind, payload_json, status
                    ) VALUES (
                        v_event_id, NEW.clause_id, NEW.adr_id, OLD.status, NEW.status, OLD.content_sha256, NEW.content_sha256,
                        v_kind, jsonb_build_object('bound_targets', NEW.bound_targets_json, 'modalities', NEW.required_modalities_json), 'recorded'
                    );
                    PERFORM pg_notify('adr_clause_events', json_build_object(
                        'event_id', v_event_id,
                        'clause_id', NEW.clause_id,
                        'adr_id', NEW.adr_id,
                        'old_status', OLD.status,
                        'new_status', NEW.status,
                        'trigger_kind', v_kind
                    )::text);
                    RETURN NEW;
                END;
                $$ LANGUAGE plpgsql;

                DROP TRIGGER IF EXISTS trg_adr_clauses_audit ON adr_clauses;
                CREATE TRIGGER trg_adr_clauses_audit
                    AFTER INSERT OR UPDATE ON adr_clauses
                    FOR EACH ROW EXECUTE FUNCTION exoflow_adr_clause_notify();
                """)
    else:
        with SQLITE_LOCK:
            conn = _get_sqlite_conn()
            try:
                conn.executescript("""
                CREATE TABLE IF NOT EXISTS workbench_auth (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    password_hash TEXT NOT NULL,
                    claimed_by TEXT NOT NULL,
                    claimed_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS workbench_sessions (
                    token_hash TEXT PRIMARY KEY,
                    actor TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS ui_preferences (
                    actor TEXT PRIMARY KEY,
                    prefs_json TEXT NOT NULL DEFAULT '{}',
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS agents_md (
                    project_id TEXT PRIMARY KEY,
                    content_md TEXT NOT NULL,
                    updated_by TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS adr_documents (
                    adr_id TEXT PRIMARY KEY,
                    file_path TEXT UNIQUE NOT NULL,
                    slug TEXT NOT NULL,
                    parent_adr_id TEXT,
                    title TEXT NOT NULL,
                    status TEXT NOT NULL,
                    adr_type TEXT NOT NULL DEFAULT 'architecture',
                    tags_json TEXT NOT NULL DEFAULT '[]',
                    raw_sha256 TEXT NOT NULL,
                    raw_md TEXT NOT NULL,
                    version INTEGER NOT NULL DEFAULT 1,
                    git_sha TEXT DEFAULT '',
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS adr_clauses (
                    clause_id TEXT PRIMARY KEY,
                    adr_id TEXT NOT NULL REFERENCES adr_documents(adr_id) ON DELETE CASCADE,
                    section_kind TEXT NOT NULL,
                    heading TEXT NOT NULL DEFAULT '',
                    heading_text TEXT NOT NULL DEFAULT '',
                    kind TEXT NOT NULL DEFAULT 'content',
                    heading_level INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL,
                    body_md TEXT NOT NULL,
                    status TEXT NOT NULL,
                    bound_targets_json TEXT NOT NULL DEFAULT '[]',
                    required_modalities_json TEXT NOT NULL DEFAULT '[]',
                    content_sha256 TEXT NOT NULL,
                    conflict_report_json TEXT NOT NULL DEFAULT '{}',
                    approved_by TEXT,
                    approved_at TEXT,
                    version INTEGER NOT NULL DEFAULT 1,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS adr_clause_links (
                    from_clause_id TEXT NOT NULL,
                    to_clause_id TEXT NOT NULL,
                    rel_type TEXT NOT NULL CHECK (rel_type IN ('DEPENDS_ON', 'CONFLICTS_WITH', 'VERIFIES', 'SUPERSEDES')),
                    rationale TEXT NOT NULL DEFAULT '',
                    PRIMARY KEY (from_clause_id, to_clause_id, rel_type)
                );
                CREATE TABLE IF NOT EXISTS adr_trigger_events (
                    event_id TEXT PRIMARY KEY,
                    clause_id TEXT NOT NULL,
                    adr_id TEXT NOT NULL,
                    old_status TEXT,
                    new_status TEXT NOT NULL,
                    old_sha TEXT,
                    new_sha TEXT NOT NULL,
                    trigger_kind TEXT NOT NULL,
                    payload_json TEXT NOT NULL DEFAULT '{}',
                    dbos_workflow_id TEXT,
                    status TEXT NOT NULL DEFAULT 'recorded',
                    result_summary TEXT DEFAULT '',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS session_events (
                    event_id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    repo_id TEXT NOT NULL DEFAULT 'exosystemsnet/exoflow',
                    branch TEXT NOT NULL DEFAULT 'main',
                    visibility TEXT NOT NULL DEFAULT 'shared',
                    author_email TEXT NOT NULL DEFAULT 'exosystemsnet@gmail.com',
                    event_type TEXT NOT NULL,
                    title TEXT NOT NULL,
                    summary TEXT NOT NULL DEFAULT '',
                    files_changed_json TEXT NOT NULL DEFAULT '[]',
                    adr_id TEXT,
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    dbos_workflow_id TEXT
                );
                CREATE TABLE IF NOT EXISTS provider_key_slots (
                    slot_id TEXT PRIMARY KEY,
                    provider TEXT NOT NULL CHECK (provider IN ('opencode', 'nvidia')),
                    slot_label TEXT NOT NULL,
                    encrypted_key TEXT NOT NULL DEFAULT '',
                    fingerprint TEXT NOT NULL DEFAULT '',
                    masked_preview TEXT NOT NULL DEFAULT '',
                    source TEXT NOT NULL DEFAULT 'managed' CHECK (source IN ('managed', 'env')),
                    enabled INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS inference_runs (
                    run_id TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    key_slot TEXT NOT NULL,
                    key_label TEXT NOT NULL DEFAULT '',
                    model TEXT NOT NULL,
                    ok INTEGER NOT NULL,
                    duration_ms INTEGER NOT NULL DEFAULT 0,
                    exit_code INTEGER,
                    error TEXT NOT NULL DEFAULT '',
                    trace_id TEXT NOT NULL DEFAULT '',
                    parent_span_id TEXT NOT NULL DEFAULT '',
                    span_id TEXT NOT NULL DEFAULT '',
                    task_category TEXT NOT NULL DEFAULT 'general',
                    ttft_ms INTEGER,
                    input_tokens INTEGER,
                    output_tokens INTEGER,
                    reasoning_tokens INTEGER,
                    cached_tokens INTEGER,
                    tool_steps INTEGER NOT NULL DEFAULT 0,
                    finish_reason TEXT NOT NULL DEFAULT '',
                    failure_category TEXT NOT NULL DEFAULT '',
                    outcome_score REAL,
                    spans_json TEXT NOT NULL DEFAULT '[]'
                );
                CREATE TABLE IF NOT EXISTS inference_outcomes (
                    outcome_id TEXT PRIMARY KEY,
                    run_id TEXT NOT NULL,
                    trace_id TEXT NOT NULL DEFAULT '',
                    source TEXT NOT NULL DEFAULT 'verifier',
                    verdict TEXT NOT NULL DEFAULT 'pass',
                    reward_score REAL NOT NULL DEFAULT 1.0,
                    reviewer_model TEXT NOT NULL DEFAULT '',
                    delta_notes TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS inference_cooldowns (
                    cooldown_key TEXT PRIMARY KEY,
                    provider TEXT NOT NULL,
                    key_slot TEXT NOT NULL,
                    key_label TEXT NOT NULL DEFAULT '',
                    model TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    deprecated INTEGER NOT NULL DEFAULT 0,
                    fail_count INTEGER NOT NULL DEFAULT 1,
                    last_error TEXT NOT NULL DEFAULT '',
                    last_failed_at TEXT NOT NULL,
                    cooldown_until_ms INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_inference_runs_created ON inference_runs (created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_inference_runs_trace ON inference_runs (trace_id);
                CREATE INDEX IF NOT EXISTS idx_inference_outcomes_run ON inference_outcomes (run_id, created_at DESC);
                CREATE VIRTUAL TABLE IF NOT EXISTS session_events_fts USING fts5(
                    event_id UNINDEXED,
                    title,
                    summary,
                    adr_id,
                    files_changed_json,
                    metadata_json
                );
                DROP TRIGGER IF EXISTS trg_adr_clauses_audit_u;
                CREATE TRIGGER trg_adr_clauses_audit_u
                AFTER UPDATE ON adr_clauses
                WHEN NEW.status IS NOT OLD.status OR NEW.content_sha256 IS NOT OLD.content_sha256
                BEGIN
                    INSERT INTO adr_trigger_events (
                        event_id, clause_id, adr_id, old_status, new_status, old_sha, new_sha,
                        trigger_kind, payload_json, status, created_at
                    ) VALUES (
                        'trg-' || lower(hex(randomblob(8))),
                        NEW.clause_id,
                        NEW.adr_id,
                        OLD.status,
                        NEW.status,
                        OLD.content_sha256,
                        NEW.content_sha256,
                        CASE
                            WHEN NEW.status = 'proposed' AND OLD.status = 'accepted' THEN 'revert_to_proposal'
                            WHEN NEW.status = 'accepted' THEN 'clause_approved'
                            ELSE 'clause_updated'
                        END,
                        json_object('bound_targets', json(NEW.bound_targets_json), 'modalities', json(NEW.required_modalities_json)),
                        'recorded',
                        strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                    );
                END;
                """)
                existing_cols = {
                    row[1] for row in conn.execute("PRAGMA table_info(inference_runs)").fetchall()
                }
                sqlite_additions = [
                    ("trace_id", "TEXT NOT NULL DEFAULT ''"),
                    ("parent_span_id", "TEXT NOT NULL DEFAULT ''"),
                    ("span_id", "TEXT NOT NULL DEFAULT ''"),
                    ("task_category", "TEXT NOT NULL DEFAULT 'general'"),
                    ("ttft_ms", "INTEGER"),
                    ("input_tokens", "INTEGER"),
                    ("output_tokens", "INTEGER"),
                    ("reasoning_tokens", "INTEGER"),
                    ("cached_tokens", "INTEGER"),
                    ("tool_steps", "INTEGER NOT NULL DEFAULT 0"),
                    ("finish_reason", "TEXT NOT NULL DEFAULT ''"),
                    ("failure_category", "TEXT NOT NULL DEFAULT ''"),
                    ("outcome_score", "REAL"),
                    ("spans_json", "TEXT NOT NULL DEFAULT '[]'"),
                ]
                for col_name, col_def in sqlite_additions:
                    if col_name not in existing_cols:
                        conn.execute(f"ALTER TABLE inference_runs ADD COLUMN {col_name} {col_def}")
                conn.commit()
            finally:
                conn.close()


def _init_dbos():
    global DB_ENGINE, POSTGRES_DSN
    SQLITE_DIR.mkdir(parents=True, exist_ok=True)
    POSTGRES_DSN = _ensure_pg_exoflow_dsn()
    if POSTGRES_DSN:
        DB_ENGINE = "postgres"
        sys_url = _to_sqlalchemy_url(POSTGRES_DSN)
    else:
        DB_ENGINE = "sqlite"
        sys_url = f"sqlite:///{DBOS_SQLITE_SYS_PATH}"

    _init_schema()
    cfg: DBOSConfig = {
        "name": "exoflow-workbench",
        "system_database_url": sys_url,
        "run_migrations": True,
        "enable_otlp": False,
        "log_level": "WARNING",
    }
    DBOS(config=cfg)
    DBOS.launch()


def _normalize_open_questions(raw_questions) -> list[dict]:
    out = []
    if not isinstance(raw_questions, list):
        return out
    for idx, q in enumerate(raw_questions):
        if isinstance(q, str) and q.strip():
            out.append({
                "id": f"oq-{hashlib.sha256(q.strip().encode()).hexdigest()[:10]}",
                "text": q.strip(),
                "status": "open",
                "resolvedBy": None,
                "resolvedAt": None,
                "promotedAdrId": None,
            })
        elif isinstance(q, dict) and str(q.get("text") or "").strip():
            text = str(q["text"]).strip()
            out.append({
                "id": str(q.get("id") or f"oq-{hashlib.sha256(text.encode()).hexdigest()[:10]}"),
                "text": text,
                "status": str(q.get("status") or "open"),
                "resolvedBy": q.get("resolvedBy"),
                "resolvedAt": q.get("resolvedAt"),
                "promotedAdrId": q.get("promotedAdrId"),
            })
    return out


def _clean_event_title(raw_title: str) -> str:
    s = str(raw_title or "").strip()
    s = re.sub(r"^#{1,6}\s+", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s or "Untitled event"


def _sanitize_existing_session_titles():
    """Remove stale leading Markdown heading markers stored in historical session_events rows."""
    rows = _query_all("SELECT event_id, title FROM session_events WHERE substr(title, 1, 1) = '#'")
    if not rows:
        return
    for r in rows:
        clean = _clean_event_title(r["title"])
        if clean == r["title"]:
            continue
        if DB_ENGINE == "postgres":
            _execute("UPDATE session_events SET title = %s WHERE event_id = %s", (clean, r["event_id"]))
        else:
            with SQLITE_LOCK:
                conn = _get_sqlite_conn()
                try:
                    conn.execute("UPDATE session_events SET title = ? WHERE event_id = ?", (clean, r["event_id"]))
                    conn.execute("UPDATE session_events_fts SET title = ? WHERE event_id = ?", (clean, r["event_id"]))
                    conn.commit()
                finally:
                    conn.close()


def _bootstrap_initial_session_events():
    """Ensure DB session_events starts with ExoFlow's real markdown session history if empty."""
    existing = _query_one("SELECT COUNT(*) AS cnt FROM session_events")
    if existing and int(existing["cnt"]) > 0:
        return
    if not SESSION_MD_PATH.exists():
        return
    parsed = parse_markdown_document("docs/session.md", SESSION_MD_PATH.read_text("utf-8"))
    for c in parsed.get("clauses", []):
        if c["kind"] == "heading" and not c["body"]:
            continue
        title = _clean_event_title(c.get("heading_text") or c["heading"] or c["section"] or "Session Note")
        record_session_event_wf({
            "repo_id": "exosystemsnet/exoflow",
            "branch": "main",
            "visibility": "shared",
            "author_email": "exosystemsnet@gmail.com",
            "event_type": "discussion",
            "title": title[:180],
            "summary": c["body"][:800],
            "files_changed": ["docs/session.md"],
            "adr_id": "session",
            "metadata": {
                "decisions": [c["body"][:320]] if "accepted" in c["body"].lower() or "approved" in c["body"].lower() else [],
                "openQuestions": [],
                "sourceClauseId": c["clause_id"],
            },
        })


def _query_all(sql: str, params=()) -> list[dict]:
    if DB_ENGINE == "postgres":
        with psycopg.connect(POSTGRES_DSN, row_factory=dict_row) as conn:
            with conn.cursor() as cur:
                cur.execute(sql, params)
                return [dict(r) for r in cur.fetchall()]
    with SQLITE_LOCK:
        conn = _get_sqlite_conn()
        try:
            cur = conn.execute(sql, params)
            return [dict(r) for r in cur.fetchall()]
        finally:
            conn.close()


def _query_one(sql: str, params=()) -> dict | None:
    rows = _query_all(sql, params)
    return rows[0] if rows else None


def _execute(sql: str, params=()):
    if DB_ENGINE == "postgres":
        with psycopg.connect(POSTGRES_DSN, autocommit=True) as conn:
            with conn.cursor() as cur:
                cur.execute(sql, params)
        return
    with SQLITE_LOCK:
        conn = _get_sqlite_conn()
        try:
            conn.execute(sql, params)
            conn.commit()
        finally:
            conn.close()


def _row_json(val, fallback):
    if isinstance(val, (dict, list)):
        return val
    if isinstance(val, str):
        try:
            return json.loads(val)
        except Exception:
            return fallback
    return fallback


def _discover_doc_files() -> list[pathlib.Path]:
    files = []
    if ADR_DIR.exists():
        for p in sorted(ADR_DIR.rglob("*.md")):
            if p.name.lower() == "readme.md":
                continue
            files.append(p)
    if GLOSSARY_MD_PATH.exists():
        files.append(GLOSSARY_MD_PATH)
    if SESSION_MD_PATH.exists():
        files.append(SESSION_MD_PATH)
    return files


def sync_docs_from_disk(force: bool = False) -> dict:
    files = _discover_doc_files()
    discovered_paths = [p.relative_to(ROOT_DIR).as_posix() for p in files]
    if discovered_paths:
        if DB_ENGINE == "postgres":
            _execute("DELETE FROM adr_documents WHERE NOT (file_path = ANY(%s))", (discovered_paths,))
        else:
            placeholders = ",".join("?" for _ in discovered_paths)
            _execute(f"DELETE FROM adr_documents WHERE file_path NOT IN ({placeholders})", tuple(discovered_paths))

    existing_map = {}
    if not force:
        for r in _query_all("SELECT file_path, raw_sha256 FROM adr_documents"):
            existing_map[r["file_path"]] = r["raw_sha256"]

    synced = 0
    for p in files:
        rel = p.relative_to(ROOT_DIR).as_posix()
        raw_md = p.read_text("utf-8")
        raw_sha = hashlib.sha256(raw_md.encode("utf-8")).hexdigest()
        if not force and existing_map.get(rel) == raw_sha:
            continue

        parsed = parse_markdown_document(rel, raw_md)
        now = utc_now_iso()
        tags_str = json.dumps(parsed.get("tags") or [])
        if DB_ENGINE == "postgres":
            with psycopg.connect(POSTGRES_DSN, autocommit=True) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO adr_documents
                            (adr_id, file_path, slug, parent_adr_id, title, status, adr_type, tags_json, raw_sha256, raw_md, version, updated_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, 1, NOW())
                        ON CONFLICT (adr_id) DO UPDATE SET
                            file_path = EXCLUDED.file_path,
                            slug = EXCLUDED.slug,
                            parent_adr_id = EXCLUDED.parent_adr_id,
                            title = EXCLUDED.title,
                            status = EXCLUDED.status,
                            adr_type = EXCLUDED.adr_type,
                            tags_json = EXCLUDED.tags_json,
                            raw_sha256 = EXCLUDED.raw_sha256,
                            raw_md = EXCLUDED.raw_md,
                            version = adr_documents.version + 1,
                            updated_at = NOW()
                        """,
                        (
                            parsed["adr_id"], rel, parsed["slug"], parsed["parent_adr_id"],
                            parsed["title"], parsed["status"], parsed["adr_type"], tags_str,
                            raw_sha, raw_md,
                        ),
                    )
                    keep_ids = []
                    for idx, cl in enumerate(parsed["clauses"]):
                        keep_ids.append(cl["clause_id"])
                        cur.execute(
                            """
                            INSERT INTO adr_clauses
                                (clause_id, adr_id, section_kind, heading, heading_text, kind, heading_level, sort_order,
                                 body_md, status, bound_targets_json, required_modalities_json, content_sha256, version, updated_at)
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s, 1, NOW())
                            ON CONFLICT (clause_id) DO UPDATE SET
                                section_kind = EXCLUDED.section_kind,
                                heading = EXCLUDED.heading,
                                heading_text = EXCLUDED.heading_text,
                                kind = EXCLUDED.kind,
                                heading_level = EXCLUDED.heading_level,
                                sort_order = EXCLUDED.sort_order,
                                body_md = EXCLUDED.body_md,
                                status = EXCLUDED.status,
                                bound_targets_json = EXCLUDED.bound_targets_json,
                                required_modalities_json = EXCLUDED.required_modalities_json,
                                content_sha256 = EXCLUDED.content_sha256,
                                version = adr_clauses.version + 1,
                                updated_at = NOW()
                            """,
                            (
                                cl["clause_id"], parsed["adr_id"], cl["section"] or "Overview",
                                cl["heading"] or "", cl["heading_text"] or "", cl["kind"], cl["level"], idx,
                                cl["body"], cl["status"], json.dumps(cl["bound_targets"]),
                                json.dumps(cl["required_modalities"]), cl["content_sha256"],
                            ),
                        )
                    if keep_ids:
                        cur.execute(
                            "DELETE FROM adr_clauses WHERE adr_id = %s AND NOT (clause_id = ANY(%s))",
                            (parsed["adr_id"], keep_ids),
                        )
        else:
            with SQLITE_LOCK:
                conn = _get_sqlite_conn()
                try:
                    conn.execute(
                        """
                        INSERT INTO adr_documents
                            (adr_id, file_path, slug, parent_adr_id, title, status, adr_type, tags_json, raw_sha256, raw_md, version, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                        ON CONFLICT (adr_id) DO UPDATE SET
                            file_path = excluded.file_path,
                            slug = excluded.slug,
                            parent_adr_id = excluded.parent_adr_id,
                            title = excluded.title,
                            status = excluded.status,
                            adr_type = excluded.adr_type,
                            tags_json = excluded.tags_json,
                            raw_sha256 = excluded.raw_sha256,
                            raw_md = excluded.raw_md,
                            version = adr_documents.version + 1,
                            updated_at = excluded.updated_at
                        """,
                        (
                            parsed["adr_id"], rel, parsed["slug"], parsed["parent_adr_id"],
                            parsed["title"], parsed["status"], parsed["adr_type"], tags_str,
                            raw_sha, raw_md, now,
                        ),
                    )
                    keep_ids = []
                    for idx, cl in enumerate(parsed["clauses"]):
                        keep_ids.append(cl["clause_id"])
                        conn.execute(
                            """
                            INSERT INTO adr_clauses
                                (clause_id, adr_id, section_kind, heading, heading_text, kind, heading_level, sort_order,
                                 body_md, status, bound_targets_json, required_modalities_json, content_sha256, version, updated_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                            ON CONFLICT (clause_id) DO UPDATE SET
                                section_kind = excluded.section_kind,
                                heading = excluded.heading,
                                heading_text = excluded.heading_text,
                                kind = excluded.kind,
                                heading_level = excluded.heading_level,
                                sort_order = excluded.sort_order,
                                body_md = excluded.body_md,
                                status = excluded.status,
                                bound_targets_json = excluded.bound_targets_json,
                                required_modalities_json = excluded.required_modalities_json,
                                content_sha256 = excluded.content_sha256,
                                version = adr_clauses.version + 1,
                                updated_at = excluded.updated_at
                            """,
                            (
                                cl["clause_id"], parsed["adr_id"], cl["section"] or "Overview",
                                cl["heading"] or "", cl["heading_text"] or "", cl["kind"], cl["level"], idx,
                                cl["body"], cl["status"], json.dumps(cl["bound_targets"]),
                                json.dumps(cl["required_modalities"]), cl["content_sha256"], now,
                            ),
                        )
                    if keep_ids:
                        placeholders = ",".join("?" for _ in keep_ids)
                        conn.execute(
                            f"DELETE FROM adr_clauses WHERE adr_id = ? AND clause_id NOT IN ({placeholders})",
                            [parsed["adr_id"], *keep_ids],
                        )
                    conn.commit()
                finally:
                    conn.close()
        synced += 1
    return {"ok": True, "synced": synced, "totalFiles": len(files)}


def compute_blast_radius(clause: dict) -> dict:
    """Compute cross-ADR target overlap & potential conflicts for a clause."""
    targets = set(clause.get("bound_targets") or [])
    adr_id = clause.get("adr_id")
    other_rows = _query_all(
        "SELECT clause_id, adr_id, status, bound_targets_json, body_md FROM adr_clauses WHERE adr_id != %s"
        if DB_ENGINE == "postgres"
        else "SELECT clause_id, adr_id, status, bound_targets_json, body_md FROM adr_clauses WHERE adr_id != ?",
        (adr_id,),
    )
    impacted_adrs = set()
    overlapping_clauses = []
    warnings = []

    for r in other_rows:
        r_targets = set(_row_json(r.get("bound_targets_json"), []))
        overlap = sorted(targets.intersection(r_targets))
        if overlap:
            impacted_adrs.add(r["adr_id"])
            overlapping_clauses.append({
                "clause_id": r["clause_id"],
                "adr_id": r["adr_id"],
                "status": r["status"],
                "sharedTargets": overlap,
            })
            if r["status"] == "accepted":
                warnings.append(f"Shares target {', '.join(overlap[:3])} with accepted ADR-{r['adr_id']} ({r['clause_id']})")

    return {
        "impactedAdrs": sorted(impacted_adrs),
        "overlappingClauses": overlapping_clauses[:12],
        "warnings": warnings[:8],
        "targetCount": len(targets),
        "computedAt": utc_now_iso(),
    }


@DBOS.step()
def dbos_step_persist_session_event(event: dict) -> dict:
    event_id = event.get("event_id") or f"ev-{uuid.uuid4().hex[:16]}"
    now = event.get("created_at") or utc_now_iso()
    metadata = dict(event.get("metadata") or {})
    if "prompt" in metadata and "userPrompt" not in metadata:
        metadata["userPrompt"] = metadata.pop("prompt")
    if isinstance(metadata.get("decisions"), str):
        metadata["decisions"] = [metadata["decisions"]] if metadata["decisions"].strip() else []
    if "openQuestions" in metadata:
        metadata["openQuestions"] = _normalize_open_questions(metadata["openQuestions"])

    files_json = json.dumps(event.get("files_changed") or [])
    meta_json = json.dumps(metadata)
    clean_title = _clean_event_title(event.get("title") or "Untitled event")
    wf_id = DBOS.workflow_id or event.get("dbos_workflow_id") or ""
    do_upsert = bool(event.get("upsert"))

    if DB_ENGINE == "postgres":
        conflict_clause = (
            """
            ON CONFLICT (event_id) DO UPDATE SET
                title = EXCLUDED.title,
                summary = EXCLUDED.summary,
                files_changed_json = EXCLUDED.files_changed_json,
                adr_id = EXCLUDED.adr_id,
                metadata_json = EXCLUDED.metadata_json
            """
            if do_upsert
            else "ON CONFLICT (event_id) DO NOTHING"
        )
        _execute(
            f"""
            INSERT INTO session_events
                (event_id, created_at, repo_id, branch, visibility, author_email, event_type, title, summary, files_changed_json, adr_id, metadata_json, dbos_workflow_id)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s::jsonb, %s)
            {conflict_clause}
            """,
            (
                event_id,
                now,
                event.get("repo_id") or "exosystemsnet/exoflow",
                event.get("branch") or "main",
                event.get("visibility") or "shared",
                event.get("author_email") or "exosystemsnet@gmail.com",
                event.get("event_type") or "work",
                clean_title,
                event.get("summary") or "",
                files_json,
                event.get("adr_id"),
                meta_json,
                wf_id,
            ),
        )
    else:
        with SQLITE_LOCK:
            conn = _get_sqlite_conn()
            try:
                if do_upsert:
                    conn.execute(
                        """
                        INSERT INTO session_events
                            (event_id, created_at, repo_id, branch, visibility, author_email, event_type, title, summary, files_changed_json, adr_id, metadata_json, dbos_workflow_id)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT (event_id) DO UPDATE SET
                            title = excluded.title,
                            summary = excluded.summary,
                            files_changed_json = excluded.files_changed_json,
                            adr_id = excluded.adr_id,
                            metadata_json = excluded.metadata_json
                        """,
                        (
                            event_id,
                            now,
                            event.get("repo_id") or "exosystemsnet/exoflow",
                            event.get("branch") or "main",
                            event.get("visibility") or "shared",
                            event.get("author_email") or "exosystemsnet@gmail.com",
                            event.get("event_type") or "work",
                            clean_title,
                            event.get("summary") or "",
                            files_json,
                            event.get("adr_id"),
                            meta_json,
                            wf_id,
                        ),
                    )
                    conn.execute("DELETE FROM session_events_fts WHERE event_id = ?", (event_id,))
                else:
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO session_events
                            (event_id, created_at, repo_id, branch, visibility, author_email, event_type, title, summary, files_changed_json, adr_id, metadata_json, dbos_workflow_id)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            event_id,
                            now,
                            event.get("repo_id") or "exosystemsnet/exoflow",
                            event.get("branch") or "main",
                            event.get("visibility") or "shared",
                            event.get("author_email") or "exosystemsnet@gmail.com",
                            event.get("event_type") or "work",
                            clean_title,
                            event.get("summary") or "",
                            files_json,
                            event.get("adr_id"),
                            meta_json,
                            wf_id,
                        ),
                    )
                conn.execute(
                    "INSERT INTO session_events_fts (event_id, title, summary, adr_id, files_changed_json, metadata_json) VALUES (?, ?, ?, ?, ?, ?)",
                    (
                        event_id,
                        clean_title,
                        event.get("summary") or "",
                        event.get("adr_id") or "",
                        files_json,
                        meta_json,
                    ),
                )
                conn.commit()
            finally:
                conn.close()
    return {"ok": True, "event_id": event_id, "dbos_workflow_id": wf_id}


@DBOS.workflow()
def record_session_event_wf(event: dict) -> dict:
    res = dbos_step_persist_session_event(event)
    metadata = event.get("metadata") if isinstance(event.get("metadata"), dict) else {}
    audits = metadata.get("auditingModels")
    if isinstance(audits, list):
        for item in audits:
            if not isinstance(item, dict):
                continue
            r_id = str(item.get("runId") or item.get("run_id") or "").strip()
            if not r_id:
                continue
            raw_out = item.get("outcome") if item.get("outcome") is not None else item.get("verdict")
            raw_score = item.get("rewardScore") if item.get("rewardScore") is not None else item.get("reward_score")
            if raw_out is None and raw_score is None:
                continue
            norm_out = str(raw_out or "").strip().lower()
            if norm_out in ("pass", "passed", "accepted", "approved", "verified"):
                verdict = "pass"
            elif norm_out in ("fail", "failed", "rejected", "reverted", "error"):
                verdict = "fail"
            elif raw_score is not None:
                verdict = "pass" if float(raw_score) >= 0.5 else "fail"
            else:
                continue
            try:
                existing = _query_one(
                    "SELECT outcome_id FROM inference_outcomes WHERE run_id = %s AND source = 'session-audit' LIMIT 1"
                    if DB_ENGINE == "postgres"
                    else "SELECT outcome_id FROM inference_outcomes WHERE run_id = ? AND source = 'session-audit' LIMIT 1",
                    (r_id,),
                )
                if not existing:
                    record_telemetry_outcome({
                        "runId": r_id,
                        "traceId": str(item.get("traceId") or item.get("trace_id") or ""),
                        "source": "session-audit",
                        "verdict": verdict,
                        **({"rewardScore": float(raw_score)} if raw_score is not None else {}),
                        "reviewerModel": str(item.get("model") or item.get("reviewerModel") or ""),
                        "deltaNotes": str(item.get("deltaNotes") or item.get("notes") or "")[:500],
                    })
            except Exception:
                pass
    return res


@DBOS.step()
def dbos_step_clause_reaction(clause_id: str, adr_id: str, action: str, actor: str, blast_report: dict) -> dict:
    wf_id = DBOS.workflow_id or f"wf-{uuid.uuid4().hex[:12]}"
    rows = _query_all(
        "SELECT event_id FROM adr_trigger_events WHERE clause_id = %s ORDER BY created_at DESC LIMIT 1"
        if DB_ENGINE == "postgres"
        else "SELECT event_id FROM adr_trigger_events WHERE clause_id = ? ORDER BY created_at DESC LIMIT 1",
        (clause_id,),
    )
    summary = (
        f"Pre-approval blast radius computed across {len(blast_report.get('impactedAdrs') or [])} sibling ADR(s)"
        if action == "proposed"
        else f"Clause accepted by {actor}; scoped execution trigger ready ({len(blast_report.get('overlappingClauses') or [])} linked edges)"
    )
    status = "awaiting_approval" if action == "proposed" else "dispatched"
    if rows:
        ev_id = rows[0]["event_id"]
        if DB_ENGINE == "postgres":
            _execute(
                "UPDATE adr_trigger_events SET dbos_workflow_id = %s, status = %s, result_summary = %s WHERE event_id = %s",
                (wf_id, status, summary, ev_id),
            )
        else:
            _execute(
                "UPDATE adr_trigger_events SET dbos_workflow_id = ?, status = ?, result_summary = ? WHERE event_id = ?",
                (wf_id, status, summary, ev_id),
            )
    return {"workflowId": wf_id, "status": status, "summary": summary}


@DBOS.workflow()
def clause_transition_wf(clause_id: str, adr_id: str, action: str, actor: str, clause_dict: dict) -> dict:
    blast = compute_blast_radius(clause_dict)
    if DB_ENGINE == "postgres":
        _execute(
            "UPDATE adr_clauses SET conflict_report_json = %s::jsonb WHERE clause_id = %s",
            (json.dumps(blast), clause_id),
        )
    else:
        _execute(
            "UPDATE adr_clauses SET conflict_report_json = ? WHERE clause_id = ?",
            (json.dumps(blast), clause_id),
        )
    reaction = dbos_step_clause_reaction(clause_id, adr_id, action, actor, blast)
    return {"blastRadius": blast, **reaction}


def _rewrite_adr_file_from_db(adr_id: str) -> dict:
    doc = _query_one(
        "SELECT * FROM adr_documents WHERE adr_id = %s" if DB_ENGINE == "postgres" else "SELECT * FROM adr_documents WHERE adr_id = ?",
        (adr_id,),
    )
    if not doc:
        raise ValueError(f"Unknown ADR '{adr_id}'")
    clauses = _query_all(
        "SELECT * FROM adr_clauses WHERE adr_id = %s ORDER BY sort_order ASC"
        if DB_ENGINE == "postgres"
        else "SELECT * FROM adr_clauses WHERE adr_id = ? ORDER BY sort_order ASC",
        (adr_id,),
    )

    doc_dict = {
        "adr_id": doc["adr_id"],
        "file_path": doc["file_path"],
        "slug": doc["slug"],
        "parent_adr_id": doc["parent_adr_id"],
        "title": doc["title"],
        "status": doc["status"],
        "adr_type": doc["adr_type"],
        "tags": _row_json(doc["tags_json"], []),
        "raw_md": doc["raw_md"],
    }
    clause_dicts = [
        {
            "clause_id": c["clause_id"],
            "adr_id": c["adr_id"],
            "kind": c["kind"],
            "level": c["heading_level"],
            "section": c["section_kind"],
            "heading": c["heading"],
            "heading_text": c["heading_text"],
            "body": c["body_md"],
            "status": c["status"],
        }
        for c in clauses
    ]

    if doc["adr_id"] == "session":
        return {"adr_id": adr_id, "file_path": doc["file_path"], "raw_md": doc["raw_md"], "status": doc["status"]}

    new_md = serialize_adr_markdown(doc_dict, clause_dicts)
    new_sha = hashlib.sha256(new_md.encode("utf-8")).hexdigest()
    statuses = [c["status"] for c in clause_dicts]
    if statuses and all(s == "accepted" for s in statuses):
        new_doc_status = "accepted"
    elif statuses and all(s == "proposed" for s in statuses):
        new_doc_status = "proposed"
    else:
        new_doc_status = "amended"

    target_file = _safe_doc_path(doc["file_path"])
    old_md = target_file.read_text("utf-8") if target_file.exists() else doc["raw_md"]
    target_file.write_text(new_md, "utf-8")

    if DB_ENGINE == "postgres":
        _execute(
            "UPDATE adr_documents SET status = %s, raw_sha256 = %s, raw_md = %s, version = version + 1, updated_at = NOW() WHERE adr_id = %s",
            (new_doc_status, new_sha, new_md, adr_id),
        )
    else:
        _execute(
            "UPDATE adr_documents SET status = ?, raw_sha256 = ?, raw_md = ?, version = version + 1, updated_at = ? WHERE adr_id = ?",
            (new_doc_status, new_sha, new_md, utc_now_iso(), adr_id),
        )
    return {
        "adr_id": adr_id,
        "file_path": doc["file_path"],
        "status": new_doc_status,
        "raw_md": new_md,
        "diff": compute_unified_diff(old_md, new_md, doc["file_path"]),
    }


def _clause_row_to_json(row: dict) -> dict:
    return {
        "clause_id": row["clause_id"],
        "adr_id": row["adr_id"],
        "section_kind": row["section_kind"],
        "heading": row["heading"],
        "heading_text": row["heading_text"],
        "kind": row["kind"],
        "heading_level": row["heading_level"],
        "sort_order": row["sort_order"],
        "body_md": row["body_md"],
        "status": row["status"],
        "bound_targets": _row_json(row.get("bound_targets_json"), []),
        "required_modalities": _row_json(row.get("required_modalities_json"), []),
        "content_sha256": row["content_sha256"],
        "conflict_report": _row_json(row.get("conflict_report_json"), {}),
        "approved_by": row.get("approved_by"),
        "approved_at": str(row["approved_at"]) if row.get("approved_at") else None,
        "version": row["version"],
        "updated_at": str(row["updated_at"]),
    }


def list_adrs(status_filter: str | None = None, query: str | None = None) -> dict:
    sync_docs_from_disk(force=False)
    docs = _query_all("SELECT * FROM adr_documents ORDER BY adr_id ASC")
    clauses = _query_all("SELECT adr_id, status FROM adr_clauses")
    counts = {}
    for c in clauses:
        bucket = counts.setdefault(c["adr_id"], {"total": 0, "accepted": 0, "proposed": 0})
        bucket["total"] += 1
        if c["status"] == "accepted":
            bucket["accepted"] += 1
        else:
            bucket["proposed"] += 1

    items = []
    q_low = (query or "").strip().lower()
    for d in docs:
        if status_filter and status_filter != "all" and d["status"] != status_filter:
            continue
        if q_low and q_low not in d["title"].lower() and q_low not in d["adr_id"].lower() and q_low not in d["file_path"].lower():
            continue
        cinfo = counts.get(d["adr_id"], {"total": 0, "accepted": 0, "proposed": 0})
        items.append({
            "adr_id": d["adr_id"],
            "file_path": d["file_path"],
            "slug": d["slug"],
            "parent_adr_id": d["parent_adr_id"],
            "title": d["title"],
            "status": d["status"],
            "adr_type": d["adr_type"],
            "tags": _row_json(d.get("tags_json"), []),
            "version": d["version"],
            "updated_at": str(d["updated_at"]),
            "clauseCounts": cinfo,
        })
    return {"ok": True, "engine": DB_ENGINE, "neon": NEON_INFO, "documents": items}


def get_adr_detail(adr_id: str) -> dict:
    sync_docs_from_disk(force=False)
    doc = _query_one(
        "SELECT * FROM adr_documents WHERE adr_id = %s" if DB_ENGINE == "postgres" else "SELECT * FROM adr_documents WHERE adr_id = ?",
        (adr_id,),
    )
    if not doc:
        return {"ok": False, "status": 404, "error": f"Document '{adr_id}' not found"}
    clauses = _query_all(
        "SELECT * FROM adr_clauses WHERE adr_id = %s ORDER BY sort_order ASC"
        if DB_ENGINE == "postgres"
        else "SELECT * FROM adr_clauses WHERE adr_id = ? ORDER BY sort_order ASC",
        (adr_id,),
    )
    triggers = _query_all(
        "SELECT * FROM adr_trigger_events WHERE adr_id = %s ORDER BY created_at DESC LIMIT 30"
        if DB_ENGINE == "postgres"
        else "SELECT * FROM adr_trigger_events WHERE adr_id = ? ORDER BY created_at DESC LIMIT 30",
        (adr_id,),
    )
    heading_by_clause = {
        c["clause_id"]: (c.get("heading_text") or c.get("section_kind") or c["clause_id"])
        for c in clauses
    }
    return {
        "ok": True,
        "document": {
            "adr_id": doc["adr_id"],
            "file_path": doc["file_path"],
            "slug": doc["slug"],
            "parent_adr_id": doc["parent_adr_id"],
            "title": doc["title"],
            "status": doc["status"],
            "adr_type": doc["adr_type"],
            "tags": _row_json(doc.get("tags_json"), []),
            "raw_md": doc["raw_md"],
            "version": doc["version"],
            "updated_at": str(doc["updated_at"]),
        },
        "clauses": [_clause_row_to_json(c) for c in clauses],
        "triggers": [
            {
                "event_id": t["event_id"],
                "clause_id": t["clause_id"],
                "clause_heading": heading_by_clause.get(t["clause_id"], t["clause_id"]),
                "old_status": t["old_status"],
                "new_status": t["new_status"],
                "trigger_kind": t["trigger_kind"],
                "dbos_workflow_id": t["dbos_workflow_id"],
                "status": t["status"],
                "result_summary": t["result_summary"],
                "created_at": str(t["created_at"]),
            }
            for t in triggers
        ],
    }


def edit_clause(payload: dict) -> dict:
    clause_id = str(payload.get("clause_id") or "").strip()
    new_body = payload.get("body_md")
    actor = str(payload.get("actor") or "owner").strip()
    if not clause_id or not isinstance(new_body, str):
        raise ValueError("clause_id and body_md are required")

    clause = _query_one(
        "SELECT * FROM adr_clauses WHERE clause_id = %s" if DB_ENGINE == "postgres" else "SELECT * FROM adr_clauses WHERE clause_id = ?",
        (clause_id,),
    )
    if not clause:
        raise ValueError(f"Clause '{clause_id}' not found")
    if clause["adr_id"] == "session":
        raise ValueError("docs/session.md notes are append-only via timeline capture")

    clean_body = new_body.strip("\n")
    new_sha = hashlib.sha256(clean_body.encode("utf-8")).hexdigest()
    from madr_parser import _modalities, _targets

    combined = f"{clean_body}\n{clause['heading']}\n{clause['section_kind']}"
    targets = _targets(combined)
    modalities = _modalities(combined)

    # Revert ONLY the modified clause to proposed when content changes (or already proposed)
    next_status = "proposed"
    now = utc_now_iso()
    if DB_ENGINE == "postgres":
        _execute(
            """
            UPDATE adr_clauses
            SET body_md = %s,
                status = %s,
                bound_targets_json = %s::jsonb,
                required_modalities_json = %s::jsonb,
                content_sha256 = %s,
                approved_by = NULL,
                approved_at = NULL,
                version = version + 1,
                updated_at = NOW()
            WHERE clause_id = %s
            """,
            (clean_body, next_status, json.dumps(targets), json.dumps(modalities), new_sha, clause_id),
        )
    else:
        _execute(
            """
            UPDATE adr_clauses
            SET body_md = ?,
                status = ?,
                bound_targets_json = ?,
                required_modalities_json = ?,
                content_sha256 = ?,
                approved_by = NULL,
                approved_at = NULL,
                version = version + 1,
                updated_at = ?
            WHERE clause_id = ?
            """,
            (clean_body, next_status, json.dumps(targets), json.dumps(modalities), new_sha, now, clause_id),
        )

    wf_res = clause_transition_wf(
        clause_id,
        clause["adr_id"],
        "proposed",
        actor,
        {"adr_id": clause["adr_id"], "bound_targets": targets},
    )
    file_res = _rewrite_adr_file_from_db(clause["adr_id"])

    record_session_event_wf({
        "event_type": "doc-edit",
        "author_email": actor,
        "title": f"Reverted clause {clause_id} to proposal",
        "summary": f"Edited clause in ADR-{clause['adr_id']}; unaffected accepted clauses remain intact.",
        "files_changed": [file_res["file_path"]],
        "adr_id": clause["adr_id"],
        "metadata": {
            "clause_id": clause_id,
            "blastRadius": wf_res.get("blastRadius"),
        },
    })

    if payload.get("runId") or payload.get("traceId"):
        try:
            record_telemetry_outcome({
                "runId": str(payload.get("runId") or ""),
                "traceId": str(payload.get("traceId") or ""),
                "source": "clause-revert",
                "verdict": "reverted",
                "rewardScore": 0.0,
                "deltaNotes": f"Clause {clause_id} reverted to proposed by {actor}",
            })
        except Exception:
            pass

    return {
        "ok": True,
        "clause_id": clause_id,
        "adr_id": clause["adr_id"],
        "status": next_status,
        "workflow": wf_res,
        "document": file_res,
    }


def approve_clause_or_doc(payload: dict) -> dict:
    clause_id = str(payload.get("clause_id") or "").strip()
    adr_id = str(payload.get("adr_id") or "").strip()
    actor = str(payload.get("actor") or "owner").strip()
    if not clause_id and not adr_id:
        raise ValueError("clause_id or adr_id is required")

    target_clauses = []
    if clause_id:
        row = _query_one(
            "SELECT * FROM adr_clauses WHERE clause_id = %s" if DB_ENGINE == "postgres" else "SELECT * FROM adr_clauses WHERE clause_id = ?",
            (clause_id,),
        )
        if not row:
            raise ValueError(f"Clause '{clause_id}' not found")
        target_clauses = [row]
        adr_id = row["adr_id"]
    else:
        target_clauses = _query_all(
            "SELECT * FROM adr_clauses WHERE adr_id = %s AND status != 'accepted' ORDER BY sort_order ASC"
            if DB_ENGINE == "postgres"
            else "SELECT * FROM adr_clauses WHERE adr_id = ? AND status != 'accepted' ORDER BY sort_order ASC",
            (adr_id,),
        )

    now = utc_now_iso()
    triggered_workflows = []
    for cl in target_clauses:
        targets = _row_json(cl.get("bound_targets_json"), [])
        modalities = _row_json(cl.get("required_modalities_json"), [])
        if DB_ENGINE == "postgres":
            _execute(
                "UPDATE adr_clauses SET status = 'accepted', approved_by = %s, approved_at = NOW(), version = version + 1, updated_at = NOW() WHERE clause_id = %s",
                (actor, cl["clause_id"]),
            )
        else:
            _execute(
                "UPDATE adr_clauses SET status = 'accepted', approved_by = ?, approved_at = ?, version = version + 1, updated_at = ? WHERE clause_id = ?",
                (actor, now, now, cl["clause_id"]),
            )
        wf_res = clause_transition_wf(
            cl["clause_id"],
            adr_id,
            "accepted",
            actor,
            {"adr_id": adr_id, "bound_targets": targets},
        )
        triggered_workflows.append({
            "clause_id": cl["clause_id"],
            "adr_id": adr_id,
            "section_kind": cl["section_kind"],
            "bound_targets": targets,
            "required_modalities": modalities,
            "body_md": cl["body_md"],
            **wf_res,
        })

    file_res = _rewrite_adr_file_from_db(adr_id)
    record_session_event_wf({
        "event_type": "decision",
        "author_email": actor,
        "title": f"Approved {len(triggered_workflows) or 1} clause(s) in ADR-{adr_id}",
        "summary": f"Scoped DBOS trigger workflow activated for ADR-{adr_id} ({file_res['status']}).",
        "files_changed": [file_res["file_path"]],
        "adr_id": adr_id,
        "metadata": {
            "decisions": [f"Approved {', '.join(w['clause_id'] for w in triggered_workflows) or adr_id}"],
            "triggeredWorkflows": [w.get("workflowId") for w in triggered_workflows],
        },
    })

    if payload.get("runId") or payload.get("traceId"):
        try:
            record_telemetry_outcome({
                "runId": str(payload.get("runId") or ""),
                "traceId": str(payload.get("traceId") or ""),
                "source": "clause-approve",
                "verdict": "accepted",
                "rewardScore": 1.0,
                "deltaNotes": f"ADR-{adr_id} approved by {actor}",
            })
        except Exception:
            pass

    return {
        "ok": True,
        "adr_id": adr_id,
        "approvedCount": len(triggered_workflows),
        "triggeredWorkflows": triggered_workflows,
        "document": file_res,
    }


def save_raw_document(payload: dict) -> dict:
    adr_id = str(payload.get("adr_id") or "").strip()
    raw_md = payload.get("raw_md")
    actor = str(payload.get("actor") or "owner").strip()
    if not adr_id or not isinstance(raw_md, str) or not raw_md.strip():
        raise ValueError("adr_id and non-empty raw_md are required")

    doc = _query_one(
        "SELECT * FROM adr_documents WHERE adr_id = %s" if DB_ENGINE == "postgres" else "SELECT * FROM adr_documents WHERE adr_id = ?",
        (adr_id,),
    )
    if not doc:
        raise ValueError(f"Document '{adr_id}' not found")
    target_path = _safe_doc_path(doc["file_path"])
    old_clauses = _query_all(
        "SELECT clause_id, content_sha256, status FROM adr_clauses WHERE adr_id = %s"
        if DB_ENGINE == "postgres"
        else "SELECT clause_id, content_sha256, status FROM adr_clauses WHERE adr_id = ?",
        (adr_id,),
    )
    old_map = {c["clause_id"]: c for c in old_clauses}

    parsed_new = parse_markdown_document(doc["file_path"], raw_md)
    reverted_clauses = []
    # Keep untouched accepted clauses intact; revert only changed accepted clauses
    adjusted_clauses = []
    for cl in parsed_new["clauses"]:
        prev = old_map.get(cl["clause_id"])
        if prev and prev["status"] == "accepted" and prev["content_sha256"] != cl["content_sha256"]:
            cl["status"] = "proposed"
            reverted_clauses.append(cl["clause_id"])
        adjusted_clauses.append(cl)

    doc_out = {
        **parsed_new,
        "raw_md": raw_md,
    }
    final_md = raw_md if not reverted_clauses else serialize_adr_markdown(doc_out, adjusted_clauses)
    old_md = target_path.read_text("utf-8") if target_path.exists() else doc["raw_md"]
    target_path.write_text(final_md, "utf-8")
    sync_docs_from_disk(force=True)

    for cid in reverted_clauses:
        clause_transition_wf(cid, adr_id, "proposed", actor, {"adr_id": adr_id, "bound_targets": []})

    record_session_event_wf({
        "event_type": "doc-edit",
        "author_email": actor,
        "title": f"Saved raw Markdown edit for ADR-{adr_id}",
        "summary": (
            f"Reverted changed clauses ({', '.join(reverted_clauses)}) to proposal while keeping unchanged clauses accepted."
            if reverted_clauses
            else f"Updated {doc['file_path']} directly from Workbench editor."
        ),
        "files_changed": [doc["file_path"]],
        "adr_id": adr_id,
    })

    return {
        "ok": True,
        "adr_id": adr_id,
        "revertedClauses": reverted_clauses,
        "diff": compute_unified_diff(old_md, final_md, doc["file_path"]),
        "detail": get_adr_detail(adr_id),
    }


def search_session_events(params: dict) -> dict:
    q = str(params.get("q") or "").strip()
    visibility = str(params.get("visibility") or "all").strip()
    author = str(params.get("author") or "all").strip()
    event_type = str(params.get("event_type") or "all").strip()
    sort_dir = "ASC" if str(params.get("sort") or "newest").lower() == "oldest" else "DESC"
    limit = min(max(1, int(params.get("limit") or 50)), 200)

    where = []
    args = []
    p = "%s" if DB_ENGINE == "postgres" else "?"

    if visibility and visibility != "all":
        where.append(f"visibility = {p}")
        args.append(visibility)
    if author and author != "all":
        where.append(f"author_email = {p}")
        args.append(author)
    if event_type and event_type != "all":
        where.append(f"event_type = {p}")
        args.append(event_type)

    if q:
        if DB_ENGINE == "postgres":
            where.append("search_tsv @@ plainto_tsquery('english', %s)")
            args.append(q)
        else:
            where.append("event_id IN (SELECT event_id FROM session_events_fts WHERE session_events_fts MATCH ?)")
            fts_q = " ".join(re.findall(r"[A-Za-z0-9_]+", q))
            args.append(fts_q or q)

    where_sql = ("WHERE " + " AND ".join(where)) if where else ""
    sql = f"SELECT * FROM session_events {where_sql} ORDER BY created_at {sort_dir} LIMIT {limit}"

    try:
        rows = _query_all(sql, tuple(args))
    except Exception:
        # Fallback substring search if FTS query syntax had special symbols
        rows = _query_all(f"SELECT * FROM session_events ORDER BY created_at {sort_dir} LIMIT {limit}")

    events = []
    for r in rows:
        meta = _row_json(r.get("metadata_json"), {})
        if "openQuestions" in meta:
            meta["openQuestions"] = _normalize_open_questions(meta["openQuestions"])
        events.append({
            "event_id": r["event_id"],
            "created_at": str(r["created_at"]),
            "repo_id": r["repo_id"],
            "branch": r["branch"],
            "visibility": r["visibility"],
            "author_email": r["author_email"],
            "event_type": r["event_type"],
            "title": r["title"],
            "summary": r["summary"],
            "files_changed": _row_json(r.get("files_changed_json"), []),
            "adr_id": r.get("adr_id"),
            "metadata": meta,
            "dbos_workflow_id": r.get("dbos_workflow_id"),
        })

    authors_rows = _query_all("SELECT DISTINCT author_email FROM session_events ORDER BY author_email ASC")
    return {
        "ok": True,
        "engine": DB_ENGINE,
        "events": events,
        "authors": [r["author_email"] for r in authors_rows if r.get("author_email")],
    }


def triage_open_question(payload: dict) -> dict:
    event_id = str(payload.get("event_id") or "").strip()
    question_id = str(payload.get("question_id") or "").strip()
    action = str(payload.get("action") or "").strip().lower()  # resolve | carry_forward | promote
    actor = str(payload.get("actor") or "owner").strip()
    target_adr_id = str(payload.get("target_adr_id") or "").strip()

    if not event_id or not question_id or action not in ("resolve", "carry_forward", "promote"):
        raise ValueError("event_id, question_id, and valid action (resolve|carry_forward|promote) are required")

    row = _query_one(
        "SELECT * FROM session_events WHERE event_id = %s" if DB_ENGINE == "postgres" else "SELECT * FROM session_events WHERE event_id = ?",
        (event_id,),
    )
    if not row:
        raise ValueError(f"Session event '{event_id}' not found")

    meta = _row_json(row.get("metadata_json"), {})
    questions = _normalize_open_questions(meta.get("openQuestions") or [])
    matched = None
    for q in questions:
        if q["id"] == question_id:
            matched = q
            break
    if not matched:
        raise ValueError(f"Open question '{question_id}' not found in event '{event_id}'")

    promoted_path = None
    if action == "resolve":
        matched["status"] = "resolved"
        matched["resolvedBy"] = actor
        matched["resolvedAt"] = utc_now_iso()
    elif action == "carry_forward":
        matched["status"] = "open"
    elif action == "promote":
        # Create a proposed draft ADR in docs/adr/ (respecting ADR-000 governance)
        existing_nums = []
        for p in ADR_DIR.glob("*.md"):
            m = re.match(r"^(\d{3})-", p.name)
            if m:
                existing_nums.append(int(m.group(1)))
        next_num = f"{(max(existing_nums) + 1) if existing_nums else 12:03d}"
        slug = re.sub(r"[^a-z0-9]+", "-", matched["text"].lower()).strip("-")[:40] or "question-proposal"
        draft_rel = f"docs/adr/{next_num}-{slug}.md"
        draft_path = _safe_doc_path(draft_rel)
        draft_md = f"""---
status: "proposed"
date: {datetime.now(timezone.utc).strftime("%Y-%m-%d")}
decision-makers:
  - {actor}
consulted: []
informed: []
type: "architecture"
tags:
  - promoted-question
---

# {next_num}. {matched["text"]}

## Context and Problem Statement

Promoted from Session Timeline open question (`{event_id}` / `{question_id}`) for formal MADR 4 evaluation prior to acceptance (`ADR-000`).

## Decision Drivers

* {matched["text"]}

## Considered Options

* **Option 1:** Keep current behavior and document constraints cleanly.
* **Option 2:** Implement the proposed design update after owner approval.

## Decision Outcome

Pending owner decision.

### Confirmation

* Verified upon explicit owner approval and scoped acceptance criteria.
"""
        draft_path.write_text(draft_md, "utf-8")
        sync_docs_from_disk(force=True)
        matched["status"] = "promoted"
        matched["resolvedBy"] = actor
        matched["resolvedAt"] = utc_now_iso()
        matched["promotedAdrId"] = target_adr_id or next_num
        promoted_path = draft_rel

    meta["openQuestions"] = questions
    meta_json = json.dumps(meta)
    if DB_ENGINE == "postgres":
        _execute("UPDATE session_events SET metadata_json = %s::jsonb WHERE event_id = %s", (meta_json, event_id))
    else:
        with SQLITE_LOCK:
            conn = _get_sqlite_conn()
            try:
                conn.execute("UPDATE session_events SET metadata_json = ? WHERE event_id = ?", (meta_json, event_id))
                conn.execute("UPDATE session_events_fts SET metadata_json = ? WHERE event_id = ?", (meta_json, event_id))
                conn.commit()
            finally:
                conn.close()

    return {"ok": True, "event_id": event_id, "question": matched, "promotedFile": promoted_path}


def get_session_context_summary() -> dict:
    adrs = list_adrs()
    recent = search_session_events({"limit": 12, "sort": "newest"})
    open_questions = []
    decisions = []
    for ev in recent.get("events", []):
        meta = ev.get("metadata") or {}
        for d in meta.get("decisions") or []:
            decisions.append({"event_id": ev["event_id"], "title": ev["title"], "decision": d})
        for q in meta.get("openQuestions") or []:
            if q.get("status", "open") == "open":
                open_questions.append({"event_id": ev["event_id"], "event_title": ev["title"], **q})
    return {
        "ok": True,
        "engine": DB_ENGINE,
        "neon": NEON_INFO,
        "adrSummary": [
            {"adr_id": d["adr_id"], "status": d["status"], "title": d["title"], "clauseCounts": d["clauseCounts"]}
            for d in adrs["documents"]
        ],
        "openQuestions": open_questions,
        "recentDecisions": decisions[:20],
        "recentEvents": recent["events"],
    }


def export_session_markdown() -> dict:
    ctx = get_session_context_summary()
    existing = SESSION_MD_PATH.read_text("utf-8") if SESSION_MD_PATH.exists() else "# ExoFlow Session Log\n"
    marker = "\n<!-- DBOS_TIMELINE_SNAPSHOT_START -->"
    base = existing.split(marker)[0].rstrip()

    lines = [
        base,
        "",
        "<!-- DBOS_TIMELINE_SNAPSHOT_START -->",
        "## DBOS Session Timeline Snapshot",
        f"* **Updated:** `{utc_now_iso()}`",
        "",
        "### Open Questions",
    ]
    if ctx["openQuestions"]:
        for oq in ctx["openQuestions"]:
            lines.append(f"* `[open]` {oq['text']} *(event `{oq['event_id']}`)*")
    else:
        lines.append("* None open right now.")
    lines.append("")
    lines.append("### Recent Captured Timeline Events")
    for ev in ctx["recentEvents"][:10]:
        lines.append(f"* **{ev['created_at'][:19]}Z** `{ev['event_type']}` — {ev['title']}")
    lines.append("<!-- DBOS_TIMELINE_SNAPSHOT_END -->")
    new_md = "\n".join(lines) + "\n"
    SESSION_MD_PATH.write_text(new_md, "utf-8")
    sync_docs_from_disk(force=True)
    return {"ok": True, "file_path": "docs/session.md", "eventCount": len(ctx["recentEvents"])}


def run_readonly_sql(payload: dict) -> dict:
    raw_sql = payload.get("sql")
    limit = int(payload.get("limit") or 200)
    clean_sql, safe_limit = validate_readonly_sql(raw_sql, limit)

    # Apply outer safety cap without modifying inner ORDER BY
    wrapped = f"SELECT * FROM ({clean_sql}) AS _q LIMIT {safe_limit}"
    rows = []
    columns = []

    if DB_ENGINE == "postgres":
        with psycopg.connect(POSTGRES_DSN, row_factory=dict_row) as conn:
            with conn.cursor() as cur:
                cur.execute("BEGIN READ ONLY")
                cur.execute("SET LOCAL statement_timeout = '3000ms'")
                cur.execute(wrapped)
                rows = [dict(r) for r in cur.fetchall()]
                columns = [desc.name for desc in (cur.description or [])]
                conn.rollback()
    else:
        conn = _get_sqlite_conn(readonly=True)
        try:
            cur = conn.execute(wrapped)
            rows = [dict(r) for r in cur.fetchall()]
            columns = [d[0] for d in (cur.description or [])]
        finally:
            conn.close()

    serialized = []
    for r in rows:
        item = {}
        for k, v in r.items():
            if isinstance(v, (dict, list, int, float, bool)) or v is None:
                item[k] = v
            else:
                item[k] = str(v)
        serialized.append(item)
    return {"ok": True, "engine": DB_ENGINE, "columns": columns, "rows": serialized, "rowCount": len(serialized)}


def list_provider_key_slots(include_encrypted: bool = False) -> dict:
    rows = _query_all("SELECT * FROM provider_key_slots ORDER BY created_at ASC, slot_id ASC")
    slots = []
    for r in rows:
        item = {
            "slot_id": r["slot_id"],
            "provider": r["provider"],
            "slot_label": r["slot_label"],
            "fingerprint": r.get("fingerprint") or "",
            "masked_preview": r.get("masked_preview") or "",
            "source": r.get("source") or "managed",
            "enabled": bool(r.get("enabled")),
            "created_at": str(r.get("created_at") or ""),
            "updated_at": str(r.get("updated_at") or ""),
        }
        if include_encrypted:
            item["encrypted_key"] = r.get("encrypted_key") or ""
        slots.append(item)
    return {"ok": True, "slots": slots}


def upsert_provider_key_slot(payload: dict) -> dict:
    slot_id = str(payload.get("slot_id") or "").strip()
    provider = str(payload.get("provider") or "").strip().lower()
    slot_label = str(payload.get("slot_label") or "").strip()
    source = str(payload.get("source") or "managed").strip().lower()
    encrypted_key = str(payload.get("encrypted_key") or "").strip()
    fingerprint = str(payload.get("fingerprint") or "").strip()
    masked_preview = str(payload.get("masked_preview") or "").strip()
    enabled = bool(payload.get("enabled", True))

    if not slot_id or not re.match(r"^[a-zA-Z0-9_-]{2,64}$", slot_id):
        raise ValueError("Valid slot_id (alphanumeric/underscore/hyphen) is required")
    if provider not in ("opencode", "nvidia"):
        raise ValueError("provider must be 'opencode' or 'nvidia'")
    if source not in ("managed", "env"):
        raise ValueError("source must be 'managed' or 'env'")
    if not slot_label:
        slot_label = slot_id
    if source == "managed" and not encrypted_key:
        raise ValueError("encrypted_key is required for managed key slots")

    now = utc_now_iso()
    if DB_ENGINE == "postgres":
        _execute(
            """
            INSERT INTO provider_key_slots
                (slot_id, provider, slot_label, encrypted_key, fingerprint, masked_preview, source, enabled, created_at, updated_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, NOW(), NOW())
            ON CONFLICT (slot_id) DO UPDATE SET
                provider = EXCLUDED.provider,
                slot_label = EXCLUDED.slot_label,
                encrypted_key = CASE WHEN EXCLUDED.encrypted_key <> '' THEN EXCLUDED.encrypted_key ELSE provider_key_slots.encrypted_key END,
                fingerprint = CASE WHEN EXCLUDED.fingerprint <> '' THEN EXCLUDED.fingerprint ELSE provider_key_slots.fingerprint END,
                masked_preview = CASE WHEN EXCLUDED.masked_preview <> '' THEN EXCLUDED.masked_preview ELSE provider_key_slots.masked_preview END,
                enabled = EXCLUDED.enabled,
                updated_at = NOW()
            """,
            (slot_id, provider, slot_label, encrypted_key, fingerprint, masked_preview, source, enabled),
        )
    else:
        _execute(
            """
            INSERT INTO provider_key_slots
                (slot_id, provider, slot_label, encrypted_key, fingerprint, masked_preview, source, enabled, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (slot_id) DO UPDATE SET
                provider = excluded.provider,
                slot_label = excluded.slot_label,
                encrypted_key = CASE WHEN excluded.encrypted_key <> '' THEN excluded.encrypted_key ELSE provider_key_slots.encrypted_key END,
                fingerprint = CASE WHEN excluded.fingerprint <> '' THEN excluded.fingerprint ELSE provider_key_slots.fingerprint END,
                masked_preview = CASE WHEN excluded.masked_preview <> '' THEN excluded.masked_preview ELSE provider_key_slots.masked_preview END,
                enabled = excluded.enabled,
                updated_at = excluded.updated_at
            """,
            (slot_id, provider, slot_label, encrypted_key, fingerprint, masked_preview, source, 1 if enabled else 0, now, now),
        )
    return {"ok": True, "slot_id": slot_id, "enabled": enabled}


def set_provider_key_enabled(payload: dict) -> dict:
    slot_id = str(payload.get("slot_id") or "").strip()
    if not slot_id:
        raise ValueError("slot_id is required")

    has_enabled = "enabled" in payload and payload.get("enabled") is not None
    enabled = bool(payload.get("enabled")) if has_enabled else True
    new_label = str(payload.get("slot_label") or "").strip() if "slot_label" in payload else ""
    new_encrypted = str(payload.get("encrypted_key") or "").strip()
    new_fp = str(payload.get("fingerprint") or "").strip()
    new_preview = str(payload.get("masked_preview") or "").strip()

    row = _query_one(
        "SELECT * FROM provider_key_slots WHERE slot_id = %s"
        if DB_ENGINE == "postgres"
        else "SELECT * FROM provider_key_slots WHERE slot_id = ?",
        (slot_id,),
    )
    if not row:
        provider = str(payload.get("provider") or "").strip().lower()
        if provider not in ("opencode", "nvidia"):
            raise ValueError(f"Key slot '{slot_id}' not found")
        return upsert_provider_key_slot({
            "slot_id": slot_id,
            "provider": provider,
            "slot_label": new_label or slot_id,
            "source": "env",
            "fingerprint": new_fp,
            "masked_preview": new_preview,
            "enabled": enabled,
        })

    if new_encrypted and row.get("source") != "managed":
        raise ValueError("Secret values cannot be modified for environment-managed credentials")

    final_enabled = bool(payload.get("enabled")) if has_enabled else bool(row.get("enabled"))
    final_label = new_label or str(row.get("slot_label") or slot_id)
    final_encrypted = new_encrypted or str(row.get("encrypted_key") or "")
    final_fp = new_fp or str(row.get("fingerprint") or "")
    final_preview = new_preview or str(row.get("masked_preview") or "")

    if DB_ENGINE == "postgres":
        _execute(
            """
            UPDATE provider_key_slots
            SET enabled = %s,
                slot_label = %s,
                encrypted_key = %s,
                fingerprint = %s,
                masked_preview = %s,
                updated_at = NOW()
            WHERE slot_id = %s
            """,
            (final_enabled, final_label, final_encrypted, final_fp, final_preview, slot_id),
        )
    else:
        _execute(
            """
            UPDATE provider_key_slots
            SET enabled = ?,
                slot_label = ?,
                encrypted_key = ?,
                fingerprint = ?,
                masked_preview = ?,
                updated_at = ?
            WHERE slot_id = ?
            """,
            (1 if final_enabled else 0, final_label, final_encrypted, final_fp, final_preview, utc_now_iso(), slot_id),
        )
    return {
        "ok": True,
        "slot_id": slot_id,
        "enabled": final_enabled,
        "slot_label": final_label,
        "fingerprint": final_fp,
        "masked_preview": final_preview,
    }


def delete_provider_key_slot(payload: dict) -> dict:
    slot_id = str(payload.get("slot_id") or "").strip()
    if not slot_id:
        raise ValueError("slot_id is required")
    row = _query_one(
        "SELECT slot_id, source FROM provider_key_slots WHERE slot_id = %s"
        if DB_ENGINE == "postgres"
        else "SELECT slot_id, source FROM provider_key_slots WHERE slot_id = ?",
        (slot_id,),
    )
    if not row:
        raise ValueError(f"Managed key slot '{slot_id}' not found")
    if row.get("source") != "managed":
        raise ValueError("Environment-configured key slots cannot be deleted; toggle enabled state instead")
    _execute(
        "DELETE FROM provider_key_slots WHERE slot_id = %s"
        if DB_ENGINE == "postgres"
        else "DELETE FROM provider_key_slots WHERE slot_id = ?",
        (slot_id,),
    )
    clear_key_cooldowns({"keySlot": slot_id})
    return {"ok": True, "slot_id": slot_id}


def _opt_int(val):
    if val is None or val == "":
        return None
    try:
        return max(0, int(val))
    except (TypeError, ValueError):
        return None


def _opt_float(val):
    if val is None or val == "":
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def record_telemetry_run(payload: dict) -> dict:
    run_id = str(payload.get("runId") or payload.get("run_id") or f"run-{uuid.uuid4().hex[:16]}")
    now = str(payload.get("ts") or utc_now_iso())
    provider = str(payload.get("provider") or "opencode").strip().lower()
    key_slot = str(payload.get("keySlot") or "").strip()
    key_label = str(payload.get("keyLabel") or payload.get("envName") or key_slot).strip()
    model = str(payload.get("model") or "").strip()
    ok = bool(payload.get("ok"))
    duration_ms = max(0, int(payload.get("durationMs") or 0))
    exit_code = payload.get("exitCode")
    if exit_code is not None:
        exit_code = int(exit_code)
    error = str(payload.get("error") or "")[:500]

    trace_id = str(payload.get("traceId") or payload.get("trace_id") or "").strip()
    parent_span_id = str(payload.get("parentSpanId") or payload.get("parent_span_id") or "").strip()
    span_id = str(payload.get("spanId") or payload.get("span_id") or "").strip()
    task_category = str(payload.get("taskCategory") or payload.get("task_category") or "general").strip().lower()[:64] or "general"
    ttft_ms = _opt_int(payload.get("ttftMs") if payload.get("ttftMs") is not None else payload.get("ttft_ms"))
    input_tokens = _opt_int(payload.get("inputTokens") if payload.get("inputTokens") is not None else payload.get("input_tokens"))
    output_tokens = _opt_int(payload.get("outputTokens") if payload.get("outputTokens") is not None else payload.get("output_tokens"))
    reasoning_tokens = _opt_int(payload.get("reasoningTokens") if payload.get("reasoningTokens") is not None else payload.get("reasoning_tokens"))
    cached_tokens = _opt_int(payload.get("cachedTokens") if payload.get("cachedTokens") is not None else payload.get("cached_tokens"))
    tool_steps = max(0, int(payload.get("toolSteps") or payload.get("tool_steps") or 0))
    finish_reason = str(payload.get("finishReason") or payload.get("finish_reason") or "").strip()[:64]
    failure_category = str(
        payload.get("failureCategory") or payload.get("failure_category") or ("ok" if ok else "error")
    ).strip().lower()[:64]
    outcome_score = _opt_float(payload.get("outcomeScore") if payload.get("outcomeScore") is not None else payload.get("outcome_score"))
    spans_val = payload.get("spans")
    spans_json = json.dumps(spans_val if isinstance(spans_val, list) else [])

    if model:
        if DB_ENGINE == "postgres":
            _execute(
                """
                INSERT INTO inference_runs
                    (run_id, created_at, provider, key_slot, key_label, model, ok, duration_ms, exit_code, error,
                     trace_id, parent_span_id, span_id, task_category, ttft_ms, input_tokens, output_tokens,
                     reasoning_tokens, cached_tokens, tool_steps, finish_reason, failure_category, outcome_score, spans_json)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
                ON CONFLICT (run_id) DO NOTHING
                """,
                (
                    run_id, now, provider, key_slot, key_label, model, ok, duration_ms, exit_code, error,
                    trace_id, parent_span_id, span_id, task_category, ttft_ms, input_tokens, output_tokens,
                    reasoning_tokens, cached_tokens, tool_steps, finish_reason, failure_category, outcome_score, spans_json,
                ),
            )
            if ok:
                _execute(
                    "DELETE FROM inference_cooldowns WHERE cooldown_key IN (%s, %s)",
                    (f"{provider}:{key_slot}:{model}", f"{provider}:{key_slot}:*"),
                )
            elif isinstance(payload.get("cooldown"), dict):
                cd = payload["cooldown"]
                ck = f"{provider}:{key_slot}:{cd.get('model') or model}"
                _execute(
                    """
                    INSERT INTO inference_cooldowns
                        (cooldown_key, provider, key_slot, key_label, model, kind, deprecated, fail_count, last_error, last_failed_at, cooldown_until_ms)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, 1, %s, %s, %s)
                    ON CONFLICT (cooldown_key) DO UPDATE SET
                        key_label = EXCLUDED.key_label,
                        kind = EXCLUDED.kind,
                        deprecated = EXCLUDED.deprecated,
                        fail_count = inference_cooldowns.fail_count + 1,
                        last_error = EXCLUDED.last_error,
                        last_failed_at = EXCLUDED.last_failed_at,
                        cooldown_until_ms = EXCLUDED.cooldown_until_ms
                    """,
                    (
                        ck,
                        provider,
                        key_slot,
                        key_label,
                        str(cd.get("model") or model),
                        str(cd.get("kind") or "error"),
                        bool(cd.get("deprecated")),
                        str(cd.get("lastError") or error)[:300],
                        str(cd.get("lastFailedAt") or now),
                        int(cd.get("cooldownUntil") or int(datetime.now(timezone.utc).timestamp() * 1000) + 90000),
                    ),
                )
        else:
            _execute(
                """
                INSERT OR IGNORE INTO inference_runs
                    (run_id, created_at, provider, key_slot, key_label, model, ok, duration_ms, exit_code, error,
                     trace_id, parent_span_id, span_id, task_category, ttft_ms, input_tokens, output_tokens,
                     reasoning_tokens, cached_tokens, tool_steps, finish_reason, failure_category, outcome_score, spans_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id, now, provider, key_slot, key_label, model, 1 if ok else 0, duration_ms, exit_code, error,
                    trace_id, parent_span_id, span_id, task_category, ttft_ms, input_tokens, output_tokens,
                    reasoning_tokens, cached_tokens, tool_steps, finish_reason, failure_category, outcome_score, spans_json,
                ),
            )
            if ok:
                _execute(
                    "DELETE FROM inference_cooldowns WHERE cooldown_key IN (?, ?)",
                    (f"{provider}:{key_slot}:{model}", f"{provider}:{key_slot}:*"),
                )
            elif isinstance(payload.get("cooldown"), dict):
                cd = payload["cooldown"]
                ck = f"{provider}:{key_slot}:{cd.get('model') or model}"
                _execute(
                    """
                    INSERT INTO inference_cooldowns
                        (cooldown_key, provider, key_slot, key_label, model, kind, deprecated, fail_count, last_error, last_failed_at, cooldown_until_ms)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
                    ON CONFLICT (cooldown_key) DO UPDATE SET
                        key_label = excluded.key_label,
                        kind = excluded.kind,
                        deprecated = excluded.deprecated,
                        fail_count = inference_cooldowns.fail_count + 1,
                        last_error = excluded.last_error,
                        last_failed_at = excluded.last_failed_at,
                        cooldown_until_ms = excluded.cooldown_until_ms
                    """,
                    (
                        ck,
                        provider,
                        key_slot,
                        key_label,
                        str(cd.get("model") or model),
                        str(cd.get("kind") or "error"),
                        1 if cd.get("deprecated") else 0,
                        str(cd.get("lastError") or error)[:300],
                        str(cd.get("lastFailedAt") or now),
                        int(cd.get("cooldownUntil") or int(datetime.now(timezone.utc).timestamp() * 1000) + 90000),
                    ),
                )
    return {"ok": True, "run_id": run_id}


def record_telemetry_outcome(payload: dict) -> dict:
    run_id = str(payload.get("runId") or payload.get("run_id") or "").strip()
    trace_id = str(payload.get("traceId") or payload.get("trace_id") or "").strip()
    if not run_id and not trace_id:
        raise ValueError("runId or traceId is required")

    target_row = None
    if run_id:
        target_row = _query_one(
            "SELECT run_id, trace_id FROM inference_runs WHERE run_id = %s"
            if DB_ENGINE == "postgres"
            else "SELECT run_id, trace_id FROM inference_runs WHERE run_id = ?",
            (run_id,),
        )
    elif trace_id:
        target_row = _query_one(
            "SELECT run_id, trace_id FROM inference_runs WHERE trace_id = %s ORDER BY created_at DESC LIMIT 1"
            if DB_ENGINE == "postgres"
            else "SELECT run_id, trace_id FROM inference_runs WHERE trace_id = ? ORDER BY created_at DESC LIMIT 1",
            (trace_id,),
        )

    resolved_run_id = target_row["run_id"] if target_row else run_id
    resolved_trace_id = (target_row["trace_id"] if target_row else "") or trace_id
    if not resolved_run_id:
        raise ValueError("Matching inference run not found")

    outcome_id = f"out-{uuid.uuid4().hex[:16]}"
    source = str(payload.get("source") or "verifier").strip().lower()[:64]
    verdict = str(payload.get("verdict") or "pass").strip().lower()[:64]
    raw_score = payload.get("rewardScore") if payload.get("rewardScore") is not None else payload.get("reward_score")
    if raw_score is None:
        reward_score = 1.0 if verdict in ("pass", "accepted", "approved", "verified") else 0.0
    else:
        reward_score = max(0.0, min(1.0, float(raw_score)))
    reviewer_model = str(payload.get("reviewerModel") or payload.get("reviewer_model") or "").strip()[:160]
    delta_notes = str(payload.get("deltaNotes") or payload.get("delta_notes") or "").strip()[:500]
    now = utc_now_iso()

    if DB_ENGINE == "postgres":
        _execute(
            """
            INSERT INTO inference_outcomes
                (outcome_id, run_id, trace_id, source, verdict, reward_score, reviewer_model, delta_notes, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (outcome_id, resolved_run_id, resolved_trace_id, source, verdict, reward_score, reviewer_model, delta_notes, now),
        )
        avg_row = _query_one(
            "SELECT AVG(reward_score) AS avg_score FROM inference_outcomes WHERE run_id = %s",
            (resolved_run_id,),
        )
        new_score = float(avg_row["avg_score"]) if avg_row and avg_row["avg_score"] is not None else reward_score
        if verdict in ("fail", "rejected", "verifier_rejection", "reverted"):
            _execute(
                "UPDATE inference_runs SET outcome_score = %s, failure_category = CASE WHEN failure_category IN ('', 'ok') THEN 'verifier_rejection' ELSE failure_category END WHERE run_id = %s",
                (new_score, resolved_run_id),
            )
        else:
            _execute(
                "UPDATE inference_runs SET outcome_score = %s, failure_category = CASE WHEN %s >= 0.8 AND ok IS TRUE AND failure_category = 'verifier_rejection' THEN 'ok' ELSE failure_category END WHERE run_id = %s",
                (new_score, reward_score, resolved_run_id),
            )
    else:
        _execute(
            """
            INSERT INTO inference_outcomes
                (outcome_id, run_id, trace_id, source, verdict, reward_score, reviewer_model, delta_notes, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (outcome_id, resolved_run_id, resolved_trace_id, source, verdict, reward_score, reviewer_model, delta_notes, now),
        )
        avg_row = _query_one(
            "SELECT AVG(reward_score) AS avg_score FROM inference_outcomes WHERE run_id = ?",
            (resolved_run_id,),
        )
        new_score = float(avg_row["avg_score"]) if avg_row and avg_row["avg_score"] is not None else reward_score
        if verdict in ("fail", "rejected", "verifier_rejection", "reverted"):
            _execute(
                "UPDATE inference_runs SET outcome_score = ?, failure_category = CASE WHEN failure_category IN ('', 'ok') THEN 'verifier_rejection' ELSE failure_category END WHERE run_id = ?",
                (new_score, resolved_run_id),
            )
        else:
            _execute(
                "UPDATE inference_runs SET outcome_score = ?, failure_category = CASE WHEN ? >= 0.8 AND ok = 1 AND failure_category = 'verifier_rejection' THEN 'ok' ELSE failure_category END WHERE run_id = ?",
                (new_score, reward_score, resolved_run_id),
            )

    return {
        "ok": True,
        "outcome_id": outcome_id,
        "run_id": resolved_run_id,
        "trace_id": resolved_trace_id,
        "outcome_score": round(new_score, 4),
    }


def _aggregate_stats(rows: list[dict], by_key: bool = False, by_category: bool = False) -> list[dict]:
    buckets = {}
    for r in rows:
        model = r.get("model")
        if not model:
            continue
        provider = r.get("provider") or "unknown"
        key_slot = r.get("key_slot") or ""
        key_label = r.get("key_label") or key_slot
        category = str(r.get("task_category") or "general").strip().lower() or "general"
        if by_category:
            bkey = f"{category}:{provider}:{key_slot}:{model}"
        elif by_key:
            bkey = f"{provider}:{key_slot}:{model}"
        else:
            bkey = f"{provider}:{model}"

        entry = buckets.get(bkey)
        if not entry:
            entry = {
                "provider": provider,
                "model": model,
                **({"keySlot": key_slot, "keyLabel": key_label} if (by_key or by_category) else {}),
                **({"taskCategory": category} if by_category else {}),
                "runs": 0,
                "successes": 0,
                "failures": 0,
                "totalDurationMs": 0,
                "maxDurationMs": 0,
                "ttftSum": 0,
                "ttftCount": 0,
                "tokenSum": 0,
                "tokenCount": 0,
                "reasoningTokenSum": 0,
                "outcomeSum": 0.0,
                "outcomeCount": 0,
                "lastRunAt": None,
                "lastError": None,
            }
            buckets[bkey] = entry
        entry["runs"] += 1
        if r.get("ok"):
            entry["successes"] += 1
        else:
            entry["failures"] += 1
            if not entry["lastError"] and r.get("error"):
                entry["lastError"] = r["error"]
        dur = int(r.get("duration_ms") or 0)
        entry["totalDurationMs"] += dur
        if dur > entry["maxDurationMs"]:
            entry["maxDurationMs"] = dur
        if r.get("ttft_ms") is not None:
            entry["ttftSum"] += int(r["ttft_ms"])
            entry["ttftCount"] += 1
        in_tok = int(r.get("input_tokens") or 0)
        out_tok = int(r.get("output_tokens") or 0)
        rsn_tok = int(r.get("reasoning_tokens") or 0)
        if r.get("input_tokens") is not None or r.get("output_tokens") is not None:
            entry["tokenSum"] += in_tok + out_tok
            entry["tokenCount"] += 1
            entry["reasoningTokenSum"] += rsn_tok
        if r.get("outcome_score") is not None:
            entry["outcomeSum"] += float(r["outcome_score"])
            entry["outcomeCount"] += 1
        if not entry["lastRunAt"]:
            entry["lastRunAt"] = str(r.get("created_at") or "")

    out = []
    for e in buckets.values():
        out.append({
            "provider": e["provider"],
            "model": e["model"],
            **({"keySlot": e["keySlot"], "keyLabel": e["keyLabel"]} if (by_key or by_category) else {}),
            **({"taskCategory": e["taskCategory"]} if by_category else {}),
            "runs": e["runs"],
            "successes": e["successes"],
            "failures": e["failures"],
            "successRate": round(e["successes"] / e["runs"], 3) if e["runs"] > 0 else None,
            "avgDurationMs": round(e["totalDurationMs"] / e["runs"]) if e["runs"] > 0 else None,
            "maxDurationMs": e["maxDurationMs"],
            "avgTtftMs": round(e["ttftSum"] / e["ttftCount"]) if e["ttftCount"] > 0 else None,
            "avgTokens": round(e["tokenSum"] / e["tokenCount"]) if e["tokenCount"] > 0 else None,
            "avgReasoningTokens": round(e["reasoningTokenSum"] / e["tokenCount"]) if e["tokenCount"] > 0 else None,
            "avgOutcomeScore": round(e["outcomeSum"] / e["outcomeCount"], 3) if e["outcomeCount"] > 0 else None,
            "lastRunAt": e["lastRunAt"],
            "lastError": e["lastError"],
        })
    return out


def _parse_iso_ts_sec(ts_val) -> float:
    s = str(ts_val or "").strip()
    if not s:
        return datetime.now(timezone.utc).timestamp()
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except Exception:
        return datetime.now(timezone.utc).timestamp()


def compute_bradley_terry_scores(run_rows: list[dict], outcome_rows: list[dict] | None = None) -> dict:
    outcome_by_run = {}
    for o in (outcome_rows or []):
        rid = str(o.get("run_id") or "")
        if rid and o.get("reward_score") is not None:
            outcome_by_run.setdefault(rid, []).append(float(o["reward_score"]))

    traces = {}
    now_sec = datetime.now(timezone.utc).timestamp()
    for r in run_rows:
        trace_id = str(r.get("trace_id") or "").strip()
        model = str(r.get("model") or "").strip()
        if not trace_id or not model:
            continue
        rid = str(r.get("run_id") or "")
        if r.get("outcome_score") is not None:
            q = float(r["outcome_score"])
        elif rid in outcome_by_run:
            vals = outcome_by_run[rid]
            q = sum(vals) / len(vals)
        else:
            q = 1.0 if r.get("ok") else 0.0
        age_hrs = max(0.0, (now_sec - _parse_iso_ts_sec(r.get("created_at"))) / 3600.0)
        decay_w = math.exp(-age_hrs / 72.0)
        bucket = traces.setdefault(trace_id, {})
        prev = bucket.get(model)
        if prev is None or q > prev[0]:
            bucket[model] = (q, decay_w)

    wins = {}
    n_pairs = {}
    models = set()
    for trace_models in traces.values():
        m_list = list(trace_models.keys())
        if len(m_list) < 2:
            continue
        for i in range(len(m_list)):
            for j in range(i + 1, len(m_list)):
                ma, mb = m_list[i], m_list[j]
                qa, wa = trace_models[ma]
                qb, wb = trace_models[mb]
                w = (wa + wb) * 0.5
                p_ab = max(0.0, min(1.0, 0.5 + 0.5 * (qa - qb)))
                p_ba = 1.0 - p_ab
                wins[(ma, mb)] = wins.get((ma, mb), 0.0) + w * p_ab
                wins[(mb, ma)] = wins.get((mb, ma), 0.0) + w * p_ba
                n_pairs[(ma, mb)] = n_pairs.get((ma, mb), 0.0) + w
                n_pairs[(mb, ma)] = n_pairs.get((mb, ma), 0.0) + w
                models.add(ma)
                models.add(mb)

    if not models:
        return {}

    sorted_models = sorted(models)
    theta = {m: 1.0 for m in sorted_models}
    eps = 0.05
    for _ in range(25):
        next_theta = {}
        for m in sorted_models:
            w_num = eps
            denom = eps
            for other in sorted_models:
                if other == m:
                    continue
                nij = n_pairs.get((m, other), 0.0)
                if nij > 0:
                    w_num += wins.get((m, other), 0.0)
                    denom += nij / max(1e-9, theta[m] + theta[other])
            next_theta[m] = max(1e-4, w_num / max(1e-9, denom))
        log_mean = sum(math.log(next_theta[m]) for m in sorted_models) / len(sorted_models)
        scale = math.exp(log_mean)
        for m in sorted_models:
            theta[m] = next_theta[m] / scale

    return {m: round(1.0 / (1.0 + math.exp(-math.log(max(1e-4, theta[m])))), 4) for m in sorted_models}


def get_telemetry_summary() -> dict:
    now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
    run_rows = _query_all("SELECT * FROM inference_runs ORDER BY created_at DESC LIMIT 500")
    outcome_rows = _query_all("SELECT * FROM inference_outcomes ORDER BY created_at DESC LIMIT 500")
    cd_rows = _query_all(
        "SELECT * FROM inference_cooldowns WHERE cooldown_until_ms > %s ORDER BY cooldown_until_ms ASC"
        if DB_ENGINE == "postgres"
        else "SELECT * FROM inference_cooldowns WHERE cooldown_until_ms > ? ORDER BY cooldown_until_ms ASC",
        (now_ms,),
    )
    active_cooldowns = []
    for c in cd_rows:
        until_ms = int(c["cooldown_until_ms"])
        active_cooldowns.append({
            "provider": c["provider"],
            "keySlot": c["key_slot"],
            "keyLabel": c.get("key_label") or c["key_slot"],
            "model": c["model"],
            "kind": c["kind"],
            "deprecated": bool(c.get("deprecated")),
            "failCount": int(c.get("fail_count") or 1),
            "lastError": c.get("last_error") or "",
            "lastFailedAt": str(c.get("last_failed_at") or ""),
            "cooldownUntil": until_ms,
            "cooldownUntilIso": datetime.fromtimestamp(until_ms / 1000.0, tz=timezone.utc).isoformat(),
        })
    recent_runs = []
    for r in reversed(run_rows[:50]):
        total_tokens = (
            int(r.get("input_tokens") or 0) + int(r.get("output_tokens") or 0)
            if (r.get("input_tokens") is not None or r.get("output_tokens") is not None)
            else None
        )
        recent_runs.append({
            "runId": r["run_id"],
            "traceId": r.get("trace_id") or "",
            "ts": str(r["created_at"]),
            "eventType": "attempt",
            "provider": r["provider"],
            "keySlot": r["key_slot"],
            "keyLabel": r.get("key_label") or r["key_slot"],
            "model": r["model"],
            "taskCategory": r.get("task_category") or "general",
            "ok": bool(r["ok"]),
            "durationMs": int(r.get("duration_ms") or 0),
            "ttftMs": r.get("ttft_ms"),
            "inputTokens": r.get("input_tokens"),
            "outputTokens": r.get("output_tokens"),
            "reasoningTokens": r.get("reasoning_tokens"),
            "cachedTokens": r.get("cached_tokens"),
            "totalTokens": total_tokens,
            "toolSteps": int(r.get("tool_steps") or 0),
            "finishReason": r.get("finish_reason") or "",
            "failureCategory": r.get("failure_category") or ("ok" if r.get("ok") else "error"),
            "outcomeScore": r.get("outcome_score"),
            "exitCode": r.get("exit_code"),
            "error": r.get("error") or None,
        })
    bt_scores = compute_bradley_terry_scores(run_rows, outcome_rows)
    return {
        "ok": True,
        "engine": DB_ENGINE,
        "activeCooldowns": active_cooldowns,
        "modelStats": _aggregate_stats(run_rows, by_key=False),
        "modelStatsByKey": _aggregate_stats(run_rows, by_key=True),
        "contextualStats": _aggregate_stats(run_rows, by_key=True, by_category=True),
        "bradleyTerryScores": bt_scores,
        "recentRuns": recent_runs,
    }


def clear_key_cooldowns(payload: dict) -> dict:
    key_slot = str(payload.get("keySlot") or payload.get("slot_id") or "").strip()
    if not key_slot:
        raise ValueError("keySlot is required")
    existing = _query_all(
        "SELECT cooldown_key FROM inference_cooldowns WHERE key_slot = %s"
        if DB_ENGINE == "postgres"
        else "SELECT cooldown_key FROM inference_cooldowns WHERE key_slot = ?",
        (key_slot,),
    )
    _execute(
        "DELETE FROM inference_cooldowns WHERE key_slot = %s"
        if DB_ENGINE == "postgres"
        else "DELETE FROM inference_cooldowns WHERE key_slot = ?",
        (key_slot,),
    )
    return {"ok": True, "slot_id": key_slot, "cleared": len(existing)}


class WorkerHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        return

    def _send_json(self, status: int, data: dict):
        body = json.dumps(data, default=str).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or "0")
        if length > 2 * 1024 * 1024:
            raise ValueError("Payload too large")
        raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        return json.loads(raw) if raw.strip() else {}

    def _require_token(self) -> bool:
        if not WORKER_TOKEN:
            return True
        provided = self.headers.get("x-exoflow-worker-token", "")
        return hmac.compare_digest(provided.encode("utf-8"), WORKER_TOKEN.encode("utf-8"))

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path == "/healthz":
            self._send_json(200, {"ok": True, "engine": DB_ENGINE, "neon": NEON_INFO})
            return
        if not self._require_token():
            self._send_json(403, {"ok": False, "error": "Forbidden"})
            return
        try:
            qs = {k: v[0] for k, v in urllib.parse.parse_qs(parsed.query).items()}
            if path == "/auth/state":
                row = _query_one("SELECT claimed_by, password_hash FROM workbench_auth WHERE id = 1")
                self._send_json(200, {
                    "ok": True,
                    "claimed": bool(row),
                    "claimedBy": row["claimed_by"] if row else None,
                    "passwordHash": row["password_hash"] if row else None,
                })
                return
            if path == "/prefs":
                actor = str(qs.get("actor") or "owner")
                row = _query_one(
                    "SELECT prefs_json FROM ui_preferences WHERE actor = %s"
                    if DB_ENGINE == "postgres"
                    else "SELECT prefs_json FROM ui_preferences WHERE actor = ?",
                    (actor,),
                )
                self._send_json(200, {"ok": True, "prefs": _row_json(row["prefs_json"], {}) if row else {}})
                return
            if path == "/adrs":
                self._send_json(200, list_adrs(qs.get("status"), qs.get("q")))
                return
            if path.startswith("/adrs/"):
                adr_id = urllib.parse.unquote(path[len("/adrs/"):])
                res = get_adr_detail(adr_id)
                self._send_json(res.get("status", 200 if res.get("ok") else 404), res)
                return
            if path == "/session/events":
                self._send_json(200, search_session_events(qs))
                return
            if path == "/session/context":
                self._send_json(200, get_session_context_summary())
                return
            if path == "/keys":
                self._send_json(200, list_provider_key_slots(include_encrypted=False))
                return
            if path == "/keys/pool":
                self._send_json(200, list_provider_key_slots(include_encrypted=True))
                return
            if path == "/telemetry/summary":
                self._send_json(200, get_telemetry_summary())
                return
            self._send_json(404, {"ok": False, "error": "Unknown GET route"})
        except Exception as exc:
            self._send_json(400, {"ok": False, "error": str(exc)})

    def do_POST(self):
        if not self._require_token():
            self._send_json(403, {"ok": False, "error": "Forbidden"})
            return
        try:
            body = self._read_json()
            path = urllib.parse.urlparse(self.path).path
            if path == "/auth/claim":
                p_hash = str(body.get("passwordHash") or "")
                actor = str(body.get("claimedBy") or "owner")
                existing = _query_one("SELECT id FROM workbench_auth WHERE id = 1")
                if existing:
                    self._send_json(409, {"ok": False, "status": 409, "error": "Admin passcode already claimed"})
                    return
                if DB_ENGINE == "postgres":
                    _execute(
                        "INSERT INTO workbench_auth (id, password_hash, claimed_by) VALUES (1, %s, %s) ON CONFLICT (id) DO NOTHING",
                        (p_hash, actor),
                    )
                else:
                    now = utc_now_iso()
                    _execute(
                        "INSERT OR IGNORE INTO workbench_auth (id, password_hash, claimed_by, claimed_at, updated_at) VALUES (1, ?, ?, ?, ?)",
                        (p_hash, actor, now, now),
                    )
                self._send_json(201, {"ok": True})
                return
            if path == "/auth/session":
                if DB_ENGINE == "postgres":
                    _execute(
                        "INSERT INTO workbench_sessions (token_hash, actor, expires_at) VALUES (%s, %s, %s) ON CONFLICT (token_hash) DO UPDATE SET expires_at = EXCLUDED.expires_at",
                        (body["tokenHash"], body["actor"], body["expiresAt"]),
                    )
                else:
                    _execute(
                        "INSERT OR REPLACE INTO workbench_sessions (token_hash, actor, created_at, expires_at) VALUES (?, ?, ?, ?)",
                        (body["tokenHash"], body["actor"], utc_now_iso(), body["expiresAt"]),
                    )
                self._send_json(200, {"ok": True})
                return
            if path == "/auth/session/verify":
                row = _query_one(
                    "SELECT actor, expires_at FROM workbench_sessions WHERE token_hash = %s"
                    if DB_ENGINE == "postgres"
                    else "SELECT actor, expires_at FROM workbench_sessions WHERE token_hash = ?",
                    (body.get("tokenHash") or "",),
                )
                if not row:
                    self._send_json(401, {"ok": False})
                    return
                self._send_json(200, {"ok": True, "actor": row["actor"], "expiresAt": str(row["expires_at"])})
                return
            if path == "/auth/session/revoke":
                _execute(
                    "DELETE FROM workbench_sessions WHERE token_hash = %s"
                    if DB_ENGINE == "postgres"
                    else "DELETE FROM workbench_sessions WHERE token_hash = ?",
                    (body.get("tokenHash") or "",),
                )
                self._send_json(200, {"ok": True})
                return
            if path == "/prefs":
                actor = str(body.get("actor") or "owner")
                prefs_json = json.dumps(body.get("prefs") or {})
                if DB_ENGINE == "postgres":
                    _execute(
                        "INSERT INTO ui_preferences (actor, prefs_json, updated_at) VALUES (%s, %s::jsonb, NOW()) ON CONFLICT (actor) DO UPDATE SET prefs_json = EXCLUDED.prefs_json, updated_at = NOW()",
                        (actor, prefs_json),
                    )
                else:
                    _execute(
                        "INSERT OR REPLACE INTO ui_preferences (actor, prefs_json, updated_at) VALUES (?, ?, ?)",
                        (actor, prefs_json, utc_now_iso()),
                    )
                self._send_json(200, {"ok": True, "prefs": body.get("prefs") or {}})
                return
            if path == "/adrs/clause/edit":
                self._send_json(200, edit_clause(body))
                return
            if path == "/adrs/clause/approve":
                self._send_json(200, approve_clause_or_doc(body))
                return
            if path == "/adrs/doc/save":
                self._send_json(200, save_raw_document(body))
                return
            if path == "/session/events":
                self._send_json(201, record_session_event_wf(body))
                return
            if path == "/session/questions/triage":
                self._send_json(200, triage_open_question(body))
                return
            if path == "/session/sql":
                self._send_json(200, run_readonly_sql(body))
                return
            if path == "/session/export-md":
                self._send_json(200, export_session_markdown())
                return
            if path == "/keys/upsert":
                self._send_json(200, upsert_provider_key_slot(body))
                return
            if path == "/keys/state":
                self._send_json(200, set_provider_key_enabled(body))
                return
            if path == "/keys/delete":
                self._send_json(200, delete_provider_key_slot(body))
                return
            if path == "/telemetry/run":
                self._send_json(201, record_telemetry_run(body))
                return
            if path == "/telemetry/outcome":
                self._send_json(201, record_telemetry_outcome(body))
                return
            if path == "/telemetry/cooldown/clear":
                self._send_json(200, clear_key_cooldowns(body))
                return
            self._send_json(404, {"ok": False, "error": "Unknown POST route"})
        except ValueError as exc:
            self._send_json(400, {"ok": False, "error": str(exc)})
        except Exception as exc:
            self._send_json(500, {"ok": False, "error": str(exc)})


if __name__ == "__main__":
    try:
        _boot_log("worker start")
        _init_dbos()
        _boot_log(f"dbos ready engine={DB_ENGINE}")
        sync_docs_from_disk(force=False)
        _boot_log("sync_docs_from_disk done")
        _bootstrap_initial_session_events()
        _sanitize_existing_session_titles()
        _boot_log(f"serving http://{WORKER_HOST}:{WORKER_PORT}")
        print(f"DBOS worker listening on http://{WORKER_HOST}:{WORKER_PORT} (engine={DB_ENGINE}, db={NEON_INFO.get('database')})", flush=True)
        server = ThreadingHTTPServer((WORKER_HOST, WORKER_PORT), WorkerHandler)
        server.serve_forever()
    except Exception as boot_exc:
        _boot_log(f"FATAL {type(boot_exc).__name__}: {boot_exc}")
        raise
