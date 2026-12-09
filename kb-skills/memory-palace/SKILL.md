---
name: memory-palace
description: Build a 2D spatial Memory Palace (explore, story walkthrough, occlusion recall quiz) aligned with Synova ADR-0007. Defaults to writing a validated ```palace block directly into the target Markdown note (single doc or wiki/_maps/ domain palace); falls back to generating a standalone interactive HTML when no .md file is given. Use when the user asks for a memory palace (记忆宫殿), visual memorization aid, spatial map with occlusion self-test, or domain palace for a knowledge note or topic.
---

# Memory Palace Builder (ADR-0007)

Produce a structured **Palace Spec JSON** and run `scripts/build_palace.py` to either **embed a ```` ```palace ```` block into the target Markdown document (default)** or **render a standalone interactive HTML** when no `.md` target is provided. Never hand-write HTML, CSS, or SVG coordinates when this skill fires.

## Workflow

### 1. Distill the source material
- **Target `.md` provided**: read the file completely before designing the palace.
  - **Single-doc palace** (`wiki/`, `sources/`, `self/`): extract **5 to 10 core rooms**, capturing exact metrics, commands, trade-offs, and pitfalls directly from the source. Keep every number faithful to the source; never invent unverified metrics (especially in `self/`).
  - **Domain / Map palace** (`wiki/_maps/*.md`): map each major topic/child note to a room with a repo-relative `docRef` (e.g. `../demo/01-first.md`), keeping only spatial framing, cross-topic causality, and 1–3 high-level anchors (**reference, never copy**). Palace order is independent of `## 阅读路线`.
- **No `.md` provided** (ad-hoc topic or pasted text): distill the topic into 5–9 core rooms grounded in verified facts.
- **Done when**: every major section or topic maps to a room with at least one concrete pitfall or counter-intuitive anchor.

### 2. Pick one layout archetype and a concrete story
Choose the layout that matches the material's natural structure:

| `layout` | Spatial shape | Best for |
|---|---|---|
| `stack` | Multi-floor cutaway building (1–3 rooms/floor) | Layered architectures, progressive troubleshooting |
| `wings` | Top hall + symmetric left/right wings + bottom control | Dual-phase or two-sided systems (offline/online, write/read) |
| `hub` | Enclosed courtyard floorplan + central rotunda | One core loop/engine coordinating sub-modules |
| `pipeline` | Serpentine factory track (3 stations per row) | Linear multi-stage lifecycles |

Build the **locus metaphor and story thread**:
- **Source already has a story/case**: keep its real scene and incident.
- **Source is pure theory / encyclopedia / map**: invent **one relatable everyday workplace or life incident** that hits a snag in every room so abstract concepts anchor to concrete physical rooms (`locusName`) and scenes (`story`).
- Write a one-line `spatialMnemonic`, assign each room a distinct `scene` prop (from the 16 blueprint props in [`SCHEMA.md`](SCHEMA.md)), mark 1 focal/incident room with `"highlight": true`, and add 2–5 labeled `links[]` for key trade-offs/flows.
- **Done when**: every room has a distinct `locusName` and `scene`, a `story` beat, and a sharp `quizPrompt` that tests oral recall without leaking the answer.

### 3. Validate and write via `build_palace.py`
Read [`SCHEMA.md`](SCHEMA.md) before authoring the JSON, then pick the matching delivery command:

- **Default (target `.md` provided)** — idempotently insert or update the ```` ```palace ```` block under `## 记忆宫殿` at EOF (preserves all existing prose, normalizes `version: 1`, verifies every `docRef` exists):
  ```bash
  python3 .agents/skills/memory-palace/scripts/build_palace.py <spec.json> --write-md <target.md>
  ```
  - After writing into Markdown, run the offline acceptance check with the shared palace validator:
    ```bash
    synova palace validate <target.md>
    ```
    It exits `0` and prints `OK:` when the block and every `docRef` resolve.
  - Respect KB layer boundaries (`AGENTS.md`): for read-only original archives in `sources/`, confirm with the user before editing or prefer writing the palace into the synthesized `wiki/` note.
  - To also preview immediately in chat (e.g. Orca inline visual), pass `-o <scratch.html>` in the same command.

- **No target `.md` provided (or user explicitly asks for standalone HTML)** — render a self-contained interactive HTML:
  ```bash
  python3 .agents/skills/memory-palace/scripts/build_palace.py <spec.json> -o <output.html>
  ```
  - In Orca chat, write `<output.html>` to the active chat-scratch folder and emit `::orca-visual{file="<bare-filename>" title="<title>"}` on its own line.
  - Only archive standalone `.html` into `sources/` when explicitly requested (`wiki/`, `self/`, and `spaces/` stay Markdown-only).

- **Validate existing Markdown blocks** (after manual edits):
  ```bash
  python3 .agents/skills/memory-palace/scripts/build_palace.py --validate-md <target.md>
  ```

- **Done when**: `build_palace.py` exits `0` with `OK:` and zero validation errors, `synova palace validate <target.md>` exits `0` after a Markdown write, and HTML output, if generated, is under 512 KB.
