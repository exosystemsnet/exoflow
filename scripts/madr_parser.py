import difflib
import hashlib
import re
from typing import Dict, List, Optional, Tuple


_TARGET_EXT_RE = re.compile(
    r"(?:docs/[A-Za-z0-9_./-]+|lib/[A-Za-z0-9_./-]+|scripts/[A-Za-z0-9_./-]+|public/[A-Za-z0-9_./-]+|"
    r"/api/[A-Za-z0-9_./:-]+|/internal/[A-Za-z0-9_./:-]+|\b[A-Za-z0-9_.-]+\.(?:rs|js|ts|py|md|sql|json|toml|yml|yaml|html|css|sh)\b|"
    r"\bADR-\d{3}(?:-\d{3})?\b|\b[A-Z][A-Z0-9_]{3,}\b)"
)
_BACKTICK_RE = re.compile(r"`([^`\n]{2,80})`")
_CLAUSE_MARKER_RE = re.compile(
    r"^\s*<!--\s*exoflow:clause\s+id=\"([A-Za-z0-9._-]+)\"(?:\s+status=\"(accepted|proposed|rejected|superseded|amended)\")?\s*-->\s*$"
)


def _slugify(text: str, max_len: int = 44) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return (slug[:max_len].strip("_")) or "clause"


def _targets(text: str) -> List[str]:
    found = set()
    for m in _BACKTICK_RE.finditer(text or ""):
        token = m.group(1).strip()
        if any(ch in token for ch in ("/", ".", "_", "-")) or token.isupper():
            if len(token) <= 72 and " " not in token:
                found.add(token)
    for m in _TARGET_EXT_RE.finditer(text or ""):
        token = m.group(0).strip(".,:;()[]")
        if token and len(token) <= 72:
            found.add(token)
    return sorted(found)[:24]


def _modalities(text: str) -> List[str]:
    low = (text or "").lower()
    mods = ["text"]
    if any(w in low for w in ("screenshot", "image", "visual", "vision", ".png", ".jpg", "figma", "ui ", "layout")):
        mods.append("image")
    if any(w in low for w in ("video", "screencast", ".mp4", ".webm")):
        mods.append("video")
    if any(w in low for w in ("audio", "speech", "whisper", "tts", ".mp3", ".wav")):
        mods.append("audio")
    if any(w in low for w in (".pdf", " pdf ", "whitepaper")):
        mods.append("pdf")
    if any(w in low for w in ("playwright", "chromium", "headless browser", "browser")):
        mods.append("browser")
    return mods


def _parse_yaml_frontmatter(raw_md: str) -> Tuple[Dict, str]:
    lines = raw_md.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}, raw_md

    end_idx = None
    for idx in range(1, len(lines)):
        if lines[idx].strip() == "---":
            end_idx = idx
            break
    if end_idx is None:
        return {}, raw_md

    fm_lines = lines[1:end_idx]
    body = "\n".join(lines[end_idx + 1 :]).lstrip("\n")
    meta: Dict = {}
    current_list_key: Optional[str] = None

    for line in fm_lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped.startswith("- ") and current_list_key:
            val = stripped[2:].strip().strip('"').strip("'")
            meta.setdefault(current_list_key, []).append(val)
            continue
        m = re.match(r"^([A-Za-z0-9_-]+)\s*:\s*(.*)$", line)
        if not m:
            continue
        key, raw_val = m.group(1).strip(), m.group(2).strip()
        if raw_val == "[]":
            meta[key] = []
            current_list_key = key
        elif raw_val == "":
            meta[key] = []
            current_list_key = key
        else:
            current_list_key = None
            meta[key] = raw_val.strip('"').strip("'")

    return meta, body


def _derive_adr_identity(rel_path: str) -> Tuple[str, str, Optional[str]]:
    clean = rel_path.replace("\\", "/").strip("/")
    if clean == "docs/session.md":
        return "session", "session", None
    if clean == "docs/glossary.md":
        return "glossary", "glossary", None

    parts = clean.split("/")
    filename = parts[-1]
    stem = filename[:-3] if filename.endswith(".md") else filename
    m_child = re.match(r"^docs/adr/(\d{3})-[^/]+/(\d{3})-(.+)\.md$", clean)
    if m_child:
        parent_id, child_num, _ = m_child.groups()
        return f"{parent_id}-{child_num}", stem, parent_id

    m_companion = re.match(r"^docs/adr/(\d{3})-[^/]+/(spec|plan)\.md$", clean)
    if m_companion:
        parent_id, doc_kind = m_companion.groups()
        return f"{parent_id}-{doc_kind}", doc_kind, parent_id

    m_top = re.match(r"^docs/adr/(\d{3})-(.+)\.md$", clean)
    if m_top:
        return m_top.group(1), stem, None

    return _slugify(stem, 32), stem, None


def _split_top_h1(body: str, fallback_title: str) -> Tuple[str, str]:
    lines = body.splitlines()
    for idx, line in enumerate(lines):
        s = line.strip()
        if not s:
            continue
        if s.startswith("# ") and not s.startswith("## "):
            title = s[2:].strip()
            rem = "\n".join(lines[idx + 1 :]).lstrip("\n")
            return title, rem
        break
    return fallback_title, body


def _strip_clause_marker(text: str) -> Tuple[Optional[str], Optional[str], str]:
    found_id: Optional[str] = None
    found_status: Optional[str] = None
    cleaned_lines = []
    for line in text.splitlines():
        m = _CLAUSE_MARKER_RE.search(line)
        if m:
            found_id = m.group(1)
            found_status = m.group(2)
            without = _CLAUSE_MARKER_RE.sub("", line).strip()
            if without:
                cleaned_lines.append(without)
        else:
            cleaned_lines.append(line)
    return found_id, found_status, "\n".join(cleaned_lines).strip("\n")


def _infer_section_kind(heading_text: str) -> str:
    low = heading_text.lower()
    if "confirmation" in low or "verification" in low:
        return "confirmation"
    if "driver" in low:
        return "decision_drivers"
    if "option" in low or "pros and cons" in low:
        return "options"
    if "outcome" in low or "architectural" in low or "design" in low:
        return "decision_outcome"
    if "consequence" in low:
        return "consequences"
    if "context" in low or "problem" in low:
        return "context"
    if "approval" in low:
        return "approval_notes"
    if "policy" in low or "config" in low or "bound" in low or "budget" in low:
        return "policy_config"
    return _slugify(heading_text, 28)


def parse_markdown_document(rel_path: str, raw_md: str) -> Dict:
    adr_id, slug, parent_adr_id = _derive_adr_identity(rel_path)
    meta, body_after_fm = _parse_yaml_frontmatter(raw_md or "")
    doc_status = str(
        meta.get("status")
        or ("active" if adr_id in ("session", "glossary") or slug in ("spec", "plan") else "proposed")
    ).lower()
    adr_type = str(
        meta.get("type")
        or (
            "glossary"
            if adr_id == "glossary"
            else "session-log"
            if adr_id == "session"
            else slug
            if slug in ("spec", "plan")
            else "architecture"
        )
    )
    tags = meta.get("tags") if isinstance(meta.get("tags"), list) else []

    title, content_body = _split_top_h1(body_after_fm, slug)

    # Split content_body by ## / ### headings into structured clauses
    lines = content_body.splitlines()
    raw_blocks: List[Dict] = []
    current_h2 = "Overview"
    active_heading = ""
    active_heading_text = ""
    active_level = 0
    buf: List[str] = []

    def _flush():
        body_str = "\n".join(buf).strip("\n")
        if not active_heading and not body_str:
            return
        raw_blocks.append({
            "h2": current_h2,
            "heading": active_heading,
            "heading_text": active_heading_text or current_h2,
            "level": active_level,
            "raw_body": body_str,
        })

    for line in lines:
        h_match = re.match(r"^(#{2,3})\s+(.+?)\s*$", line)
        if h_match:
            _flush()
            buf = []
            hashes, text = h_match.group(1), h_match.group(2).strip()
            active_level = len(hashes)
            if active_level == 2:
                current_h2 = text
            active_heading = line.strip()
            active_heading_text = text
        else:
            buf.append(line)
    _flush()

    clauses: List[Dict] = []
    seen_ids: Dict[str, int] = {}

    default_clause_status = "accepted" if doc_status == "accepted" else "proposed"
    if adr_id in ("session", "glossary") or slug in ("spec", "plan"):
        default_clause_status = "accepted" if doc_status in ("accepted", "active") else "proposed"

    for idx, blk in enumerate(raw_blocks):
        marker_id, marker_status, clean_body = _strip_clause_marker(blk["raw_body"])
        heading_text = blk["heading_text"] or f"Section {idx + 1}"
        if marker_id:
            base_id = marker_id
        else:
            base_id = f"{adr_id}.{_slugify(heading_text, 40)}"

        count = seen_ids.get(base_id, 0) + 1
        seen_ids[base_id] = count
        clause_id = base_id if count == 1 else f"{base_id}_{count}"

        section_kind = _infer_section_kind(heading_text if blk["level"] <= 2 else blk["h2"])
        clause_status = marker_status or default_clause_status
        combined_text = f"{clean_body}\n{blk['heading']}\n{section_kind}"
        kind = "heading" if blk["heading"] and not clean_body.strip() else "content"

        clauses.append({
            "clause_id": clause_id,
            "adr_id": adr_id,
            "section": section_kind,
            "heading": blk["heading"],
            "heading_text": heading_text,
            "kind": kind,
            "level": blk["level"],
            "body": clean_body,
            "status": clause_status,
            "bound_targets": _targets(combined_text),
            "required_modalities": _modalities(combined_text),
            "content_sha256": hashlib.sha256(clean_body.strip("\n").encode("utf-8")).hexdigest(),
        })

    return {
        "adr_id": adr_id,
        "slug": slug,
        "parent_adr_id": parent_adr_id,
        "title": title,
        "status": doc_status,
        "adr_type": adr_type,
        "tags": tags,
        "clauses": clauses,
        "frontmatter": meta,
    }


def _render_frontmatter(meta: Dict, status: str, adr_type: str, tags: List[str]) -> str:
    date_val = meta.get("date") or "2026-12-12"
    dm = meta.get("decision-makers") if isinstance(meta.get("decision-makers"), list) and meta.get("decision-makers") else ["exonomyapp / exosystemsnet"]
    consulted = meta.get("consulted") if isinstance(meta.get("consulted"), list) else []
    informed = meta.get("informed") if isinstance(meta.get("informed"), list) else []

    out = [
        "---",
        f'status: "{status}"',
        f"date: {date_val}",
    ]
    out.append("decision-makers:")
    for item in dm:
        out.append(f"  - {item}")
    if consulted:
        out.append("consulted:")
        for item in consulted:
            out.append(f"  - {item}")
    else:
        out.append("consulted: []")
    if informed:
        out.append("informed:")
        for item in informed:
            out.append(f"  - {item}")
    else:
        out.append("informed: []")
    out.append(f'type: "{meta.get("type") or adr_type or "architecture"}"')
    tag_list = tags or (meta.get("tags") if isinstance(meta.get("tags"), list) else [])
    if tag_list:
        out.append("tags:")
        for t in tag_list:
            out.append(f"  - {t}")
    else:
        out.append("tags: []")
    out.append("---")
    return "\n".join(out)


def serialize_adr_markdown(doc_dict: Dict, clause_dicts: List[Dict]) -> str:
    raw_md = str(doc_dict.get("raw_md") or "")
    meta, _ = _parse_yaml_frontmatter(raw_md) if raw_md else ({}, "")

    statuses = [str(c.get("status") or "").lower() for c in clause_dicts if c.get("status")]
    if statuses and all(s == "accepted" for s in statuses):
        derived_status = "accepted"
    elif statuses and all(s == "proposed" for s in statuses):
        derived_status = "proposed"
    elif statuses and "proposed" in statuses and "accepted" in statuses:
        derived_status = "amended"
    else:
        derived_status = str(doc_dict.get("status") or meta.get("status") or "proposed").lower()

    fm = _render_frontmatter(
        meta,
        derived_status,
        str(doc_dict.get("adr_type") or "architecture"),
        list(doc_dict.get("tags") or []),
    )
    title = str(doc_dict.get("title") or doc_dict.get("slug") or "ADR").strip()

    sections: List[str] = [fm, "", f"# {title}", ""]
    mixed = derived_status == "amended"

    for cl in clause_dicts:
        heading = str(cl.get("heading") or "").strip()
        body = str(cl.get("body") or "").strip("\n")
        cid = str(cl.get("clause_id") or "")
        cstatus = str(cl.get("status") or derived_status)

        if heading:
            sections.append(heading)
            sections.append("")
        if cid and (mixed or cstatus != derived_status):
            sections.append(f'<!-- exoflow:clause id="{cid}" status="{cstatus}" -->')
        if body:
            sections.append(body)
            sections.append("")

    return "\n".join(sections).rstrip() + "\n"


def compute_unified_diff(old_md: str, new_md: str, file_path: str) -> str:
    old_lines = (old_md or "").splitlines(keepends=True)
    new_lines = (new_md or "").splitlines(keepends=True)
    diff = difflib.unified_diff(
        old_lines,
        new_lines,
        fromfile=f"a/{file_path}",
        tofile=f"b/{file_path}",
        lineterm="",
    )
    return "\n".join(line.rstrip("\n") for line in diff)
