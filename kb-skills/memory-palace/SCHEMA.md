# Palace Spec JSON Schema (ADR-0007)

Reference for `scripts/build_palace.py`, Synova's native ```` ```palace ```` renderer, and `assets/template.html`.

## Embedding in Markdown (Synova default)

Embed validated JSON inside a ```` ```palace ```` fenced code block (Synova also accepts ```` ```palace-json ```` for backward compatibility; always write ```` ```palace ````):

````markdown
## 记忆宫殿

```palace
{
  "version": 1,
  "id": "example-palace",
  "title": "示例空间记忆宫殿",
  "layout": "stack",
  ...
}
```
````

## Top-level fields

| Field | Required | Type | Notes |
|---|---|---|---|
| `version` | No | int | Schema version, defaults to `1` (`build_palace.py` inserts `"version": 1` automatically) |
| `id` | Yes | string | Stable slug (used as `weakSpots` key prefix `palace:<id>:<roomId>` in Synova and `localStorage` key in standalone HTML) |
| `title` | Yes | string | Palace header title |
| `icon` | No | string | Single emoji before title (default `🏛️`) |
| `subtitle` | No | string | One-line summary under title |
| `storyBadge` | No | string | Short pill highlighting the central incident |
| `roofLabel` | No | string | Text centered in the SVG roof triangle |
| `roofTone` | No | tone | One of `amber`, `blue`, `cyan`, `rose`, `emerald`, `violet` |
| `spatialMnemonic` | No | string | One-line spatial recall hook shown above the SVG in Explore mode |
| `journeyLabel` | No | string | Label for Journey button (e.g. `一单动线`, `职场排雷故事`) |
| `journeyHint` | No | string | Hint shown above SVG in Journey mode |
| `defaultRoomId` | No | string | Initial highlighted room id (defaults to `rooms[0].id`); string-only, must equal a string `rooms[].id` (integers are rejected by `synova palace validate`) |
| `layout` | Yes | string | One of `stack`, `wings`, `hub`, `pipeline` |
| `rooms` | Yes | array | 2–12 room objects (sweet spot: 6–9) |
| `links` | No | array | Labeled causal connectors between rooms: `[{ from, to, label, tone?, dashed? }]` (recommended 2–5 key trade-off/flow arrows) |
| `cheatStrip` | No | object | Optional bottom quick-comparison strip (`{ title?, items: [{ title, tag?, tone?, body }] }`, 2–4 items; `title` is optional and falls back to a default heading) |

## Room object (`rooms[]`)

| Field | Required | Type | Notes |
|---|---|---|---|
| `id` | Yes | string/int | Unique room id referenced by the layout descriptor |
| `locusName` | Yes | string | Physical room/scene name — **stays visible in Occlusion Quiz mode** (avoid putting the tested jargon here) |
| `icon` | No | string | Emoji anchor for the room |
| `scene` | No | string | Built-in miniature blueprint prop sketch drawn in the room corner (**stays visible in Quiz mode as a visual landmark**). Pick a distinct one per room from: `scale`, `elevator`, `buckets`, `compressor`, `disk`, `factory`, `vault`, `gate`, `bookshelf`, `glassroom`, `conveyor`, `radar`, `magnifier`, `lab`, `ledger`, `shield` |
| `highlight` | No | boolean | Adds architectural diagonal-hatch emphasis + double frame (Von Restorff focus for the key "crime scene" / central room) |
| `zone` | No | string | Floor/wing label shown in the right-hand inspector badge |
| `tone` | No | tone | Optional override of the floor/wing tone |
| `techTitle` | Yes | string | Full technical heading shown in the detail panel |
| `svgTitle` | No | string | Shorter heading for narrow SVG cards (falls back to `techTitle`) |
| `shortCue` | No | string | Ultra-short visual cue line inside the SVG room (hidden in quiz mode) |
| `badge` | No | string | Optional highlight pill at bottom-left of tall SVG rooms |
| `story` | Yes | string | Narrative scene tying the everyday incident to this room; supports `**bold**` and `` `code` `` |
| `points` | Yes | string[] | 2–4 high-density technical takeaways; supports `**bold**` and `` `code` `` |
| `code` | No | string | Optional concise SQL/code/formula snippet rendered in monospace |
| `chips` | No | string[] | 2–4 crisp metric/parameter chips |
| `calloutLabel` | No | string | Label for the bottom red box (default `易错红线 / 追问防线`) |
| `callout` | No | string | Key trap, counter-intuitive benchmark, or interview follow-up defense |
| `quizPrompt` | Yes | string | Oral-recall question shown when the room is occluded in Quiz mode |
| `docRef` | No | string | Standard repo-relative `.md` path (e.g. `../demo/01-first.md`, optional `#anchor`). Used in **Domain / Map Palaces** (`wiki/_maps/*.md`) to link each room to its target note for backlinks, broken-link checks, learning/FSRS status overlays, and zoomable drill-down. Never use absolute paths or URLs |

## Single-doc Palace vs Domain Map Palace

| Kind | Where it lives | `docRef` | Content discipline |
|---|---|---|---|
| **Single-doc Palace** | `wiki/`, `self/`, or `sources/` `.md` | Usually omitted | Anchors concrete mechanisms, metrics, commands, and pitfalls from that single document |
| **Domain Map Palace** | `wiki/_maps/*.md` | Points to each child `.md` note | **Reference, never copy**: keep only spatial framing, cross-topic causality, and 1–3 high-level anchors per room. Independent of `## 阅读路线` |

## Layout-specific descriptors

Include the descriptor matching `layout`:

### 1. `layout: "stack"`
```json
{
  "layout": "stack",
  "floors": [
    { "badge": "5F", "title": "会用", "subtitle": "记下来", "tone": "amber", "rooms": ["r1"] },
    { "badge": "4F", "title": "查得快", "subtitle": "三步找到", "tone": "blue", "rooms": ["r2", "r3"] }
  ],
  "pipes": [
    { "afterFloor": 0, "tone": "rose", "label": "跨层因果管道 →" }
  ]
}
```
- Max 3 rooms per floor. `pipes[].afterFloor` is the 0-based floor index after which a horizontal annotated connector band is inserted.

### 2. `layout: "wings"`
```json
{
  "layout": "wings",
  "wings": {
    "topLabel": "顶层门厅",
    "topTone": "amber",
    "top": ["r1"],
    "left":  { "label": "📦 左翼 · 离线阶段", "shortLabel": "左翼·离线", "tone": "cyan",   "rooms": ["r2", "r3", "r4", "r5"] },
    "right": { "label": "⚡ 右翼 · 在线阶段", "shortLabel": "右翼·在线", "tone": "violet", "rooms": ["r6", "r7", "r8"] },
    "bottomLabel": "底层中控",
    "bottomTone": "emerald",
    "bottom": ["r9"]
  }
}
```
- `top` and `bottom` are optional. Left and right columns auto-equalize their bottom edge regardless of room count difference, with an automatic bridge arrow through the center service shaft.

### 3. `layout: "hub"`
```json
{
  "layout": "hub",
  "hub": {
    "center": "r1",
    "centerLabel": "中庭沙盘厅",
    "centerTone": "rose",
    "westHallLabel": "西回廊",
    "eastHallLabel": "东回廊",
    "satellites": ["r2", "r3", "r4", "r5", "r6"]
  }
}
```
- Renders an enclosed **courtyard floorplan** (north/south walled wings with 90° door swings facing a paved cloister walkway around a central rotunda). Pair with `links[]` to route labeled causal trade-off arrows cleanly through the cloister corridors.

### 4. `layout: "pipeline"`
```json
{
  "layout": "pipeline",
  "pipeline": {
    "order": ["r1", "r2", "r3", "r4", "r5", "r6"]
  }
}
```
- Lays out rooms in serpentine rows of 3 along a dual-rail factory track. Omit `pipeline.order` to use the natural `rooms[]` order.
