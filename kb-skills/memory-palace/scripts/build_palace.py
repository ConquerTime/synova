#!/usr/bin/env python3
"""Validate a Memory Palace JSON spec and write it into Markdown or HTML.

Default Synova workflow (ADR-0007): write/update a ```palace fenced block in a target .md file.
Standalone workflow: render a self-contained interactive HTML file when no .md target is provided
(or pass both --write-md and -o to update Markdown and generate a preview HTML in one step).

Usage:
    # Write or update ```palace block inside a Markdown document
    python3 build_palace.py <spec.json> --write-md <target.md>

    # Generate standalone HTML (when no target .md is provided, or for inline preview)
    python3 build_palace.py <spec.json> -o <output.html>

    # Do both at once
    python3 build_palace.py <spec.json> --write-md <target.md> -o <preview.html>

    # Validate existing ```palace / ```palace-json blocks in a Markdown file
    python3 build_palace.py --validate-md <target.md>
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
from pathlib import Path
from typing import Any

VALID_LAYOUTS = {"stack", "wings", "hub", "pipeline"}
VALID_TONES = {"amber", "blue", "cyan", "rose", "emerald", "violet"}
VALID_SCENES = {
    "scale", "elevator", "buckets", "compressor", "disk", "factory",
    "vault", "gate", "bookshelf", "glassroom", "conveyor", "radar",
    "magnifier", "lab", "ledger", "shield",
}
MAX_HTML_BYTES = 512 * 1024  # Orca inline visual ceiling

# Matches ```palace or ```palace-json fenced code blocks (0-3 leading spaces)
PALACE_FENCE_RE = re.compile(
    r"(?m)^(?P<indent>[ ]{0,3})```(?P<lang>palace(?:-json)?)[ \t]*\r?\n"
    r"(?P<body>.*?)"
    r"^[ ]{0,3}```[ \t]*(?:\r?\n|$)",
    re.DOTALL,
)


def _validate_doc_ref(doc_ref: Any, prefix: str, md_dir: Path | None, allow_broken: bool) -> list[str]:
    errs: list[str] = []
    if not isinstance(doc_ref, str) or not doc_ref.strip():
        return [f"{prefix}.docRef must be a non-empty relative .md path."]
    raw = doc_ref.strip()
    if raw.startswith(("/", "~", "http://", "https://", "file://")) or re.match(r"^[A-Za-z]:[/\\]", raw):
        return [f"{prefix}.docRef '{raw}' must be a repo-relative path (no absolute/URL paths)."]
    path_part = raw.split("#", 1)[0]
    if not path_part.endswith(".md"):
        errs.append(f"{prefix}.docRef '{raw}' must point to a .md file.")
    elif md_dir is not None and not allow_broken:
        resolved = (md_dir / path_part).resolve()
        if not resolved.exists():
            errs.append(
                f"{prefix}.docRef '{raw}' target not found relative to {md_dir} "
                f"(pass --allow-broken-docref to skip existence check)."
            )
    return errs


def validate_spec(
    spec: Any,
    *,
    md_dir: Path | None = None,
    allow_broken_docref: bool = False,
) -> list[str]:
    errors: list[str] = []
    if not isinstance(spec, dict):
        return ["Spec root must be a JSON object."]

    version = spec.get("version")
    if version is not None and version != 1:
        errors.append(f"Unsupported schema version '{version}'. Expected 1.")

    for req in ("id", "title", "layout", "rooms"):
        if not spec.get(req):
            errors.append(f"Missing required top-level field: '{req}'.")

    layout = spec.get("layout")
    if layout and layout not in VALID_LAYOUTS:
        errors.append(
            f"Invalid layout '{layout}'. Expected one of: {sorted(VALID_LAYOUTS)}."
        )

    rooms = spec.get("rooms")
    if not isinstance(rooms, list) or len(rooms) < 2:
        errors.append("'rooms' must be a non-empty array with at least 2 rooms.")
        return errors

    room_ids: set[str] = set()
    for i, room in enumerate(rooms):
        prefix = f"rooms[{i}]"
        if not isinstance(room, dict):
            errors.append(f"{prefix} must be an object.")
            continue
        rid = room.get("id")
        if not rid or not isinstance(rid, (str, int)):
            errors.append(f"{prefix}.id is required (string or int).")
        else:
            srid = str(rid)
            if srid in room_ids:
                errors.append(f"Duplicate room id: '{rid}'.")
            room_ids.add(srid)
        for field in ("locusName", "techTitle", "story", "quizPrompt"):
            if not room.get(field):
                errors.append(f"{prefix}.{field} is required.")
        pts = room.get("points")
        if not isinstance(pts, list) or len(pts) == 0:
            errors.append(f"{prefix}.points must be a non-empty list of strings.")
        tone = room.get("tone")
        if tone and tone not in VALID_TONES:
            errors.append(
                f"{prefix}.tone '{tone}' invalid; use one of {sorted(VALID_TONES)}."
            )
        scene = room.get("scene")
        if scene and scene not in VALID_SCENES:
            errors.append(
                f"{prefix}.scene '{scene}' invalid; use one of {sorted(VALID_SCENES)}."
            )
        if "highlight" in room and not isinstance(room["highlight"], bool):
            errors.append(f"{prefix}.highlight must be a boolean.")
        if "docRef" in room and room["docRef"] is not None:
            errors.extend(_validate_doc_ref(room["docRef"], prefix, md_dir, allow_broken_docref))

    def check_id_refs(ids: Any, ctx: str) -> set[str]:
        seen: set[str] = set()
        if not isinstance(ids, list):
            errors.append(f"{ctx} must be a list of room ids.")
            return seen
        for rid in ids:
            srid = str(rid)
            if srid not in room_ids:
                errors.append(f"{ctx} references unknown room id '{rid}'.")
            seen.add(srid)
        return seen

    placed: set[str] = set()
    if layout == "stack":
        floors = spec.get("floors")
        if not isinstance(floors, list) or not floors:
            errors.append("layout='stack' requires a non-empty 'floors' list.")
        else:
            for fi, fl in enumerate(floors):
                if not isinstance(fl, dict) or not fl.get("rooms"):
                    errors.append(f"floors[{fi}] must be an object with 'rooms'.")
                    continue
                if len(fl["rooms"]) > 3:
                    errors.append(
                        f"floors[{fi}] has {len(fl['rooms'])} rooms (max 3 per floor for readability)."
                    )
                placed |= check_id_refs(fl["rooms"], f"floors[{fi}].rooms")

    elif layout == "wings":
        wings = spec.get("wings")
        if not isinstance(wings, dict):
            errors.append("layout='wings' requires a 'wings' object.")
        else:
            if wings.get("top"):
                placed |= check_id_refs(wings["top"], "wings.top")
            for side in ("left", "right"):
                wing = wings.get(side)
                if not isinstance(wing, dict) or not wing.get("rooms"):
                    errors.append(f"wings.{side} must be an object with 'rooms'.")
                else:
                    placed |= check_id_refs(wing["rooms"], f"wings.{side}.rooms")
            if wings.get("bottom"):
                placed |= check_id_refs(wings["bottom"], "wings.bottom")

    elif layout == "hub":
        hub = spec.get("hub")
        if not isinstance(hub, dict):
            errors.append("layout='hub' requires a 'hub' object.")
        else:
            center = hub.get("center")
            if center is None or str(center) not in room_ids:
                errors.append("hub.center must reference a valid room id.")
            else:
                placed.add(str(center))
            placed |= check_id_refs(hub.get("satellites"), "hub.satellites")

    elif layout == "pipeline":
        pipe = spec.get("pipeline")
        if pipe and "order" in pipe:
            placed |= check_id_refs(pipe["order"], "pipeline.order")
        else:
            placed = set(room_ids)

    missing = room_ids - placed
    if missing:
        errors.append(f"Rooms defined but not placed in layout: {sorted(missing)}.")

    links = spec.get("links")
    if links is not None:
        if not isinstance(links, list):
            errors.append("'links' must be a list of {from, to, label?, tone?}.")
        else:
            for li, lk in enumerate(links):
                if not isinstance(lk, dict):
                    errors.append(f"links[{li}] must be an object.")
                    continue
                for end in ("from", "to"):
                    ref = lk.get(end)
                    if ref is None or str(ref) not in room_ids:
                        errors.append(f"links[{li}].{end} references unknown room id '{ref}'.")
                ltone = lk.get("tone")
                if ltone and ltone not in VALID_TONES:
                    errors.append(f"links[{li}].tone '{ltone}' invalid.")

    return errors


def normalize_spec(spec: dict[str, Any]) -> dict[str, Any]:
    """Ensure ADR-0007 canonical field ordering with version=1."""
    if "version" in spec:
        return spec
    return {"version": 1, **spec}


def format_palace_fence(spec: dict[str, Any]) -> str:
    body = json.dumps(normalize_spec(spec), ensure_ascii=False, indent=2)
    if re.search(r"(?m)^[ ]{0,3}```", body):
        raise ValueError("Palace JSON body contains a line starting with triple backticks.")
    return f"```palace\n{body}\n```\n"


def upsert_palace_in_markdown(md_path: Path, spec: dict[str, Any], section_heading: str) -> str:
    """Insert or update the ```palace fenced block in md_path idempotently.

    Rules:
    1. If a ```palace / ```palace-json block with matching spec['id'] exists, replace it in place.
    2. Else if exactly one palace block exists in the document, replace it in place.
    3. Else if multiple palace blocks exist with different ids, append under the palace section.
    4. Else if no palace block exists, append under `## <section_heading>` (reusing an existing
       heading if present, or creating one at EOF).
    """
    if not md_path.exists():
        raise FileNotFoundError(f"Target Markdown file does not exist: {md_path}")

    original = md_path.read_text(encoding="utf-8")
    fence = format_palace_fence(spec)
    target_id = str(spec.get("id", ""))

    matches = list(PALACE_FENCE_RE.finditer(original))
    replace_match = None
    for m in matches:
        try:
            existing = json.loads(m.group("body"))
            if isinstance(existing, dict) and str(existing.get("id", "")) == target_id:
                replace_match = m
                break
        except json.JSONDecodeError:
            continue

    if replace_match is None and len(matches) == 1:
        replace_match = matches[0]

    if replace_match is not None:
        updated = original[: replace_match.start()] + fence + original[replace_match.end() :]
        action = "updated"
    else:
        heading_re = re.compile(rf"(?m)^##[ \t]+{re.escape(section_heading)}[ \t]*\r?$")
        hm = heading_re.search(original)
        if hm:
            # Insert right before the next H1/H2 after the palace heading, or at EOF
            next_h = re.search(r"(?m)^#{1,2}[ \t]+", original[hm.end() :])
            insert_at = hm.end() + next_h.start() if next_h else len(original)
            prefix = original[:insert_at].rstrip("\n")
            suffix = original[insert_at:].lstrip("\n")
            updated = f"{prefix}\n\n{fence}" + (f"\n{suffix}" if suffix else "")
        else:
            trimmed = original.rstrip("\n")
            sep = "\n\n" if trimmed else ""
            updated = f"{trimmed}{sep}## {section_heading}\n\n{fence}"
        action = "inserted"

    md_path.write_text(updated, encoding="utf-8")
    return action


def validate_markdown_file(md_path: Path, *, allow_broken_docref: bool = False) -> int:
    if not md_path.exists():
        print(f"File not found: {md_path}", file=sys.stderr)
        return 1
    text = md_path.read_text(encoding="utf-8")
    matches = list(PALACE_FENCE_RE.finditer(text))
    if not matches:
        print(f"No ```palace or ```palace-json block found in {md_path}", file=sys.stderr)
        return 1

    has_error = False
    for idx, m in enumerate(matches, start=1):
        try:
            spec = json.loads(m.group("body"))
        except json.JSONDecodeError as exc:
            print(f"Block #{idx} ({m.group('lang')}) JSON parse error: {exc}", file=sys.stderr)
            has_error = True
            continue
        errs = validate_spec(spec, md_dir=md_path.parent, allow_broken_docref=allow_broken_docref)
        if errs:
            print(f"Block #{idx} (id={spec.get('id')}) validation failed:", file=sys.stderr)
            for e in errs:
                print(f"  - {e}", file=sys.stderr)
            has_error = True
        else:
            print(
                f"OK: block #{idx} in {md_path} valid "
                f"(id={spec['id']}, {len(spec['rooms'])} rooms, layout={spec['layout']})"
            )
    return 1 if has_error else 0


def render_html(spec: dict[str, Any], template_path: Path) -> str:
    tpl = template_path.read_text(encoding="utf-8")
    placeholder = "/*__PALACE_DATA__*/null"
    if placeholder not in tpl:
        raise RuntimeError(f"Template missing placeholder '{placeholder}': {template_path}")

    # Escape '</' so embedded code snippets cannot prematurely close <script>
    payload = json.dumps(normalize_spec(spec), ensure_ascii=False, separators=(",", ":")).replace(
        "</", "<\\/"
    )
    out = tpl.replace("__PALACE_TITLE__", html.escape(str(spec.get("title", "空间记忆宫殿"))))
    out = out.replace(placeholder, payload, 1)
    return out


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Validate a Memory Palace spec and write it to Markdown (default) and/or HTML."
    )
    parser.add_argument(
        "spec",
        nargs="?",
        help="Path to palace spec JSON, or '-' to read stdin (omit when using --validate-md).",
    )
    parser.add_argument(
        "--write-md",
        dest="write_md",
        help="Target .md file to insert/update a ```palace fenced block (Synova ADR-0007 default).",
    )
    parser.add_argument(
        "--section",
        default="记忆宫殿",
        help="H2 heading used when appending a new palace block to Markdown (default: 记忆宫殿).",
    )
    parser.add_argument(
        "-o",
        "--output",
        help="Optional output path for standalone self-contained HTML.",
    )
    parser.add_argument(
        "--validate-md",
        dest="validate_md",
        help="Validate existing ```palace / ```palace-json blocks in a Markdown file.",
    )
    parser.add_argument(
        "--allow-broken-docref",
        action="store_true",
        help="Do not fail validation when a room's docRef target file does not yet exist.",
    )
    parser.add_argument(
        "--template",
        default=str(Path(__file__).resolve().parent.parent / "assets" / "template.html"),
        help="Path to HTML template (defaults to skill's assets/template.html).",
    )
    args = parser.parse_args()

    if args.validate_md:
        return validate_markdown_file(
            Path(args.validate_md), allow_broken_docref=args.allow_broken_docref
        )

    if not args.spec:
        parser.error("Provide a spec JSON path (or '-'), or use --validate-md <file.md>.")
    if not args.write_md and not args.output:
        parser.error("Provide at least one target: --write-md <file.md> and/or -o <out.html>.")

    raw = sys.stdin.read() if args.spec == "-" else Path(args.spec).read_text(encoding="utf-8")
    try:
        spec = json.loads(raw)
    except json.JSONDecodeError as exc:
        print(f"JSON parse error: {exc}", file=sys.stderr)
        return 1

    md_path = Path(args.write_md) if args.write_md else None
    errors = validate_spec(
        spec,
        md_dir=md_path.parent if md_path else None,
        allow_broken_docref=args.allow_broken_docref,
    )
    if errors:
        print("Palace spec validation failed:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    spec = normalize_spec(spec)

    if md_path is not None:
        action = upsert_palace_in_markdown(md_path, spec, args.section)
        print(
            f"OK: {action} ```palace block in {md_path} "
            f"(id={spec['id']}, {len(spec['rooms'])} rooms, layout={spec['layout']})"
        )

    if args.output:
        out_html = render_html(spec, Path(args.template))
        encoded = out_html.encode("utf-8")
        if len(encoded) > MAX_HTML_BYTES:
            print(
                f"Warning: output size {len(encoded)} bytes exceeds 512 KB inline visual limit.",
                file=sys.stderr,
            )
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(encoded)
        print(
            f"OK: wrote {out_path} ({len(encoded)} bytes, {len(spec['rooms'])} rooms, layout={spec['layout']})"
        )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
