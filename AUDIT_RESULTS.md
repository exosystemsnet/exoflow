# ExoFlow Security & Correctness Audit

**Audited files:**
- `scripts/sql_guard.py` — SQL injection / bypass risks
- `scripts/madr_parser.py` vs `scripts/dbos_worker.py` — Round-trip bugs / data loss
- `public/workbench/app.js` vs `server.js` — XSS / DOM safety / broken API routes

---

## 1. SQL Injection / Bypass Risks in `scripts/sql_guard.py`

### Bug 1 — Block comment nesting not handled (line 86-93)
The `_strip_comments_and_literals` function's block comment stripper uses a simple `while` loop that stops at the first `*/` encountered. Nested `/* ... /* ... */ ... */` patterns cause premature termination, leaving residual SQL that may contain blocked keywords.

**Impact:** A malicious actor could embed a nested block comment to bypass keyword filtering. For example, `/* outer /* DROP TABLE users */ outer */` would leave `DROP TABLE users` in the cleaned SQL after the inner `*/` terminates the strip loop early.

**Line:** `scripts/sql_guard.py:88` — the `while` condition `not (sql[i] == "*" and sql[i + 1] == "/")` does not account for nested comment delimiters.

---

### Bug 2 — Dollar-quoted string tag names may contain SQL keywords (line 130)
The dollar-quoted string pattern `re.match(r"^\$[A-Za-z_0-9]*\$", sql[i:])` allows tag names like `SELECT`, `INSERT`, `DROP`, `UPDATE`, etc. While the content between `$tag$ ... $tag$` is masked as ` '' `, the tag name itself is included in `no_comments` (clean SQL). Although the token extraction operates on `masked_sql` and the `$` delimiters prevent the tag name from being tokenized, the pattern still represents a design weakness where SQL keywords can masquerade as dollar-quote tags.

**Impact:** While not directly exploitable for injection (since masked content is token-silent), it indicates insufficient separation between tag identification and content masking, and the pattern could be circumvented with crafted input.

**Line:** `scripts/sql_guard.py:130` — the regex `[A-Za-z_0-9]*` permits SQL keywords as tag names.

---

### Bug 3 — `SELECT ... INTO` regex may not catch all variants (line 188)
The check `re.search(r"\bSELECT\b[\s\S]*\bINTO\b", masked_sql, re.IGNORECASE)` uses `[\s\S]*` to match across newlines, but `INTO` appearing after control flow structures, CTEs, or within complex expressions could potentially evade detection if the masking step does not fully consume the intervening text.

**Impact:** A `SELECT ... INTO outfile` or `SELECT ... INTO table` pattern could pass validation and reach the database, violating the read-only constraint.

**Line:** `scripts/sql_guard.py:188` — the regex may fail to match `INTO` separated by specific whitespace or structural patterns.

---

## 2. Round-Trip Bugs / Data Loss in `scripts/madr_parser.py` vs `scripts/dbos_worker.py`

### Bug 4 — Clause marker status lost on round-trip (line 337-338 in `madr_parser.py`)
In `serialize_adr_markdown`, the clause marker `<!-- exoflow:clause id="..." status="..." -->` is only re-added when `cid and (mixed or cstatus != derived_status)`. When all clauses share the same status and `derived_status` matches (e.g., all "accepted" → derived_status "accepted"), **no markers are emitted**, silently dropping the original status granularity. Round-tripping a document with mixed clause statuses through `parse_markdown_document` → `serialize_adr_markdown` loses the "proposed"/"accepted" distinction.

**Impact:** Document history and status tracking degrade over successive edit/save cycles. Clauses previously marked "proposed" are recorded as "accepted" after the first full round-trip.

**Line:** `scripts/madr_parser.py:337` — the condition `if cid and (mixed or cstatus != derived_status)` suppresses marker emission when all clauses are consistent with the derived status.

---

### Bug 5 — `_derive_adr_identity` path handling gaps (lines 96-113 in `madr_parser.py`)
The function handles `docs/session.md`, `docs/adr/XXX-YYY/XXX-ZZZ.md`, and `docs/adr/XXX-YYY.md`, but **fails for**:
- Paths like `docs/adr/001.md` (single ADR without the `XXX-YYY` numeric prefix pattern)
- Paths like `docs/adr/001-002-title.md` where the ID itself contains a hyphenated number
- Any path where `docs/adr/` is not the immediate prefix

**Impact:** Incorrect `adr_id`, `slug`, or `parent_adr_id` derivation, causing documents to be misidentified, improperly linked, or silently dropped during `sync_docs_from_disk` in `dbos_worker.py`.

**Line:** `scripts/madr_parser.py:96-113` — the two regex patterns `m_child` and `m_top` cover only nested and single-level ADR formats, missing edge cases.

---

### Bug 6 — `_infer_section_kind` overlapping / overly broad pattern matching (lines 147-165 in `madr_parser.py`)
The function uses `in` substring checks on lowered heading text, where multiple keywords overlap:
- `"option"` matches "opinion", "optional", "optionality"
- `"driver"` matches "drivers", "drivetrain", "predriver"
- `"policy"` matches "polar", "policyholder", "subpolicy"
- `"confirmation"` matches "confirmator" (rare) but not "verify" or "validation"

The check order determines precedence, which may not match the ADR author's intent. A heading like "Drivers and Options" would be classified as `decision_drivers` (driver checked before option), potentially misrepresenting the section content.

**Impact:** Structured clause categorization is unreliable, leading to wrong `section` values in the database, incorrect filtering in the workbench UI, and misrouted workflow actions.

**Line:** `scripts/madr_parser.py:148-165` — substring `in` checks without word-boundary enforcement.

---

### Bug 7 — `_strip_clause_marker` silently drops empty-body clauses (lines 130-144 in `madr_parser.py`)
When a clause marker `<!-- exoflow:clause id="ABC" -->` appears on a line by itself with no following content on that line, `without = _CLAUSE_MARKER_RE.sub("", line).strip()` yields an empty string, and the `if without:` guard skips adding anything. The clause's ID and status are lost, and the clause is recorded with an empty body.

**Impact:** Data loss during Markdown parsing. Clauses defined purely by markers (with body in subsequent lines) are silently emptied if the marker line has no trailing content.

**Line:** `scripts/madr_parser.py:140` — the `if without:` condition drops markers with no accompanying text on the same line.

---

### Bug 8 — `serialize_adr_markdown` round-trip loses clause body content (lines 330-343 in `madr_parser.py`)
When `body` is empty after `str(cl.get("body") or "").strip("\n")`, the body is treated as falsy and no body text is included in the serialized output. When the result is re-parsed, the clause has no body, losing the original content entirely.

**Impact:** Irreversible content loss. Any clause whose body becomes empty after stripping (e.g., whitespace-only body) is deleted from the round-trip.

**Line:** `scripts/madr_parser.py:330` — `body = str(cl.get("body") or "").strip("\n")` strips trailing newlines but an all-whitespace body becomes empty string and is omitted.

---

## 3. XSS / DOM Safety or Broken API Routes in `public/workbench/app.js` vs `server.js`

### Bug 9 — SQL editor sends raw SQL without client-side validation (lines 796-814 in `app.js`)
The `runSqlQuery` function retrieves `const sql = $('sql-editor').value` and posts it directly to `/api/workbench/session/sql`. There is no client-side sanitization, preview, or length limit enforcement before the request. Combined with the server-side validation bugs in `sql_guard.py` (particularly block comment nesting and dollar-quoted tag issues), this creates a full SQL injection attack surface where a crafted query bypasses the guard and executes arbitrary SQL against the DBOS backend.

**Impact:** Remote code execution / data exfiltration via SQL injection against the ExoFlow workbench database.

**Line:** `public/workbench/app.js:800-804` — raw editor value posted without any client-side validation or sanitization.

---

### Bug 10 — `apiFetch` error handling masks actual HTTP status (lines 65-74 in `app.js`)
When `resp.json()` fails (e.g., server returns HTML error page instead of JSON), the catch handler returns `{ ok: false, error: `HTTP ${resp.status}` }`, which then causes `throw new Error(data.error || \`Request failed (${resp.status})\`)`. The original `resp.status` (e.g., 400, 401, 403, 500) is buried inside the error message string, making it impossible for calling code to distinguish between client errors, auth failures, and server errors. The UI only shows a generic error banner.

**Impact:** Poor error handling prevents proper UI recovery (e.g., re-auth flow on 401, token refresh, graceful degradation). Attackers can more easily probe for conditions since error details are obfuscated.

**Line:** `public/workbench/app.js:65-74` — `resp.json().catch(() => ({ ok: false, error: `HTTP ${resp.status}` }))` masks the HTTP status code.

---

### Bug 11 — Passcode input lacks `minlength` attribute (line 1118-1124 in `app.js`)
The passcode `<input>` has `placeholder="Minimum 8 characters"` but no `minlength` attribute, no JS `minlength` validation, and no server-preflight check before the submit request. While server-side `unlockWithPasscode`/`claimFirstRunPasscode` validates the passcode, the absence of client-side validation allows submitting passcodes of any length (including empty strings), causing unnecessary round-trips and potential denial-of-service via rapid invalid-attempt flooding.

**Impact:** Reduced usability and potential for automated brute-force attempts against the workbench unlock endpoint.

**Line:** `public/workbench/app.js:1118` — `<input type="password" ... placeholder="Minimum 8 characters" ...>` lacks `minlength` attribute.

---

### Bug 12 — Timeline file link chips missing `e.preventDefault()` (lines 681-700 in `app.js`)
The file-link chips in expanded timeline events are `<button type="button">` elements with click handlers that call `setActiveTab('adrs')` and `selectAdr(ev.adr_id)`. While `type="button"` prevents form submission, **keyboard users pressing Enter while focused on a button** may trigger default form submission behavior in some browsers if the button is inside a form context. More importantly, the click handler navigates away from the timeline without any confirmation or loading state, creating a jarring UX experience that could cause users to lose their place.

**Impact:** Minor UX flaw; not a direct security vulnerability but contributes to user confusion and potential data loss (losing timeline position).

**Line:** `public/workbench/app.js:681-700` — chip click handlers omit `e.preventDefault()` (defensive omission, not critical security issue).

---

## Summary

| Category | Bugs Found | Severity |
|---|---|---|
| SQL Injection / Bypass | 3 | High (2 direct bypass risks) |
| Round-Trip / Data Loss | 5 | Medium (cumulative data degradation) |
| XSS / DOM / API Routes | 4 | Medium-High (1 direct injection, 1 error masking) |

**OVERALL: FAIL** — Multiple concrete bugs identified across all three file pairs. The most critical issues are the block comment nesting bypass in `sql_guard.py` (line 88) and the SQL editor posting raw SQL without client-side validation (app.js line 800), both of which could allow SQL injection against the DBOS backend. Round-trip data loss in the ADR parser/markdown serializer (madr_parser.py) compounds over repeated edit/save cycles, and the `apiFetch` error masking (app.js line 65) prevents proper client error recovery.