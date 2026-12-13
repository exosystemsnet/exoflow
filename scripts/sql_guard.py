import re
from typing import Tuple

BLOCKED_KEYWORDS = {
    "INSERT",
    "UPDATE",
    "DELETE",
    "DROP",
    "ALTER",
    "CREATE",
    "TRUNCATE",
    "GRANT",
    "REVOKE",
    "COPY",
    "CALL",
    "DO",
    "EXECUTE",
    "PREPARE",
    "DEALLOCATE",
    "VACUUM",
    "ANALYZE",
    "REINDEX",
    "CLUSTER",
    "LOCK",
    "SET",
    "RESET",
    "BEGIN",
    "COMMIT",
    "ROLLBACK",
    "SAVEPOINT",
    "RELEASE",
    "PRAGMA",
    "ATTACH",
    "DETACH",
    "REPLACE",
    "MERGE",
    "UPSERT",
    "COMMENT",
    "SECURITY",
    "OWNER",
    "LOAD_EXTENSION",
    "EXPLAIN",
    "INTO",
}

BLOCKED_IDENTIFIERS = (
    "workbench_auth",
    "workbench_sessions",
    "pg_read_file",
    "pg_read_binary_file",
    "pg_ls_dir",
    "pg_stat_file",
    "pg_sleep",
    "pg_terminate_backend",
    "pg_cancel_backend",
    "pg_shadow",
    "pg_authid",
    "lo_import",
    "lo_export",
    "lo_get",
    "lo_put",
    "dblink",
    "query_to_xml",
)


def _strip_comments_and_literals(sql: str) -> Tuple[str, str]:
    """Return (sql_without_comments, masked_sql_for_token_inspection)."""
    no_comments = []
    masked = []
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        nxt = sql[i + 1] if i + 1 < n else ""

        # Line comment -- ...
        if ch == "-" and nxt == "-":
            i += 2
            while i < n and sql[i] != "\n":
                i += 1
            no_comments.append(" ")
            masked.append(" ")
            continue

        # Nested block comment /* ... */ (PostgreSQL supports nesting)
        if ch == "/" and nxt == "*":
            depth = 1
            i += 2
            while i < n and depth > 0:
                if i + 1 < n and sql[i] == "/" and sql[i + 1] == "*":
                    depth += 1
                    i += 2
                elif i + 1 < n and sql[i] == "*" and sql[i + 1] == "/":
                    depth -= 1
                    i += 2
                else:
                    i += 1
            if depth > 0:
                raise ValueError("Unterminated block comment in SQL query")
            no_comments.append(" ")
            masked.append(" ")
            continue

        # Single-quoted string literal
        if ch == "'":
            start = i
            i += 1
            closed = False
            while i < n:
                if sql[i] == "'":
                    if i + 1 < n and sql[i + 1] == "'":
                        i += 2
                        continue
                    i += 1
                    closed = True
                    break
                i += 1
            if not closed:
                raise ValueError("Unterminated string literal in SQL query")
            no_comments.append(sql[start:i])
            masked.append(" '' ")
            continue

        # Double-quoted identifier
        if ch == '"':
            start = i
            i += 1
            closed = False
            while i < n:
                if sql[i] == '"':
                    if i + 1 < n and sql[i + 1] == '"':
                        i += 2
                        continue
                    i += 1
                    closed = True
                    break
                i += 1
            if not closed:
                raise ValueError("Unterminated quoted identifier in SQL query")
            ident = sql[start:i]
            no_comments.append(ident)
            masked.append(f" {ident} ")
            continue

        # Dollar-quoted Postgres string ($tag$...$tag$)
        if ch == "$":
            m = re.match(r"^\$[A-Za-z_0-9]*\$", sql[i:])
            if m:
                tag = m.group(0)
                end_pos = sql.find(tag, i + len(tag))
                if end_pos == -1:
                    raise ValueError("Unterminated dollar-quoted string in SQL query")
                full_lit = sql[i : end_pos + len(tag)]
                no_comments.append(full_lit)
                masked.append(" '' ")
                i = end_pos + len(tag)
                continue

        no_comments.append(ch)
        masked.append(ch)
        i += 1

    return "".join(no_comments).strip(), "".join(masked).strip()


def validate_readonly_sql(raw_sql, limit: int = 200) -> Tuple[str, int]:
    """Validate SQL strictly as a single read-only SELECT/WITH query safe for subquery wrapping."""
    if not isinstance(raw_sql, str) or not raw_sql.strip():
        raise ValueError("SQL query is required")

    try:
        parsed_limit = int(limit or 200)
    except (TypeError, ValueError) as exc:
        raise ValueError("limit must be an integer") from exc
    safe_limit = min(max(1, parsed_limit), 500)

    clean_sql, masked_sql = _strip_comments_and_literals(raw_sql)
    if not clean_sql or not masked_sql:
        raise ValueError("SQL query is empty")

    # Strip at most one trailing semicolon
    if masked_sql.endswith(";"):
        masked_sql = masked_sql[:-1].rstrip()
        clean_sql = clean_sql.rstrip()
        if clean_sql.endswith(";"):
            clean_sql = clean_sql[:-1].rstrip()

    if ";" in masked_sql:
        raise ValueError("Multiple SQL statements are not allowed")

    tokens = re.findall(r"[A-Za-z_][A-Za-z0-9_]*", masked_sql)
    if not tokens:
        raise ValueError("No valid SQL tokens found")

    first = tokens[0].upper()
    if first not in ("SELECT", "WITH"):
        raise ValueError("Only read-only SELECT or WITH queries are permitted")

    upper_tokens = {t.upper() for t in tokens}
    blocked_found = sorted(upper_tokens.intersection(BLOCKED_KEYWORDS))
    if blocked_found:
        raise ValueError(f"Blocked SQL keyword(s): {', '.join(blocked_found)}")

    lowered_masked = masked_sql.lower()
    for ident in BLOCKED_IDENTIFIERS:
        if re.search(rf"\b{re.escape(ident)}\b", lowered_masked):
            raise ValueError(f"Access to restricted relation or function '{ident}' is not permitted")

    return clean_sql, safe_limit
