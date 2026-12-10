# MyStudyBoard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A free, Greek, installable web app where an AI tutor teaches an uploaded lecture PDF on a live
handwritten whiteboard. The tutor speaks, answers questions and corrects the student's writing. Wolfie runs the
final comprehension check.

**Architecture:**
- A static single-page app (Vite + Preact + TypeScript). It calls the Google Gemini REST API directly from the
  browser with each user's own key.
- Pure modules (schema validation, layout, AI request building, the lesson engine) are unit-tested with Vitest
  against fakes. The board is an imperative SVG renderer with an ink canvas on top.
- Full flows are tested with Playwright, with Gemini responses served from fixtures.

**Tech Stack:**
- Vite 6, Preact 10, TypeScript (strict)
- Libraries: roughjs, pdfjs-dist, idb, vite-plugin-pwa
- Fonts: @fontsource/playpen-sans, @fontsource/klee-one, @fontsource/zen-kurenaido
- Testing: Vitest + fake-indexeddb, and Playwright (preinstalled Chromium, `--trace off`)

**Spec:** `docs/design.md` (with `docs/reference-design.webp` as the approved look)

## Global Constraints

**Language and look**
- All visible text and all AI output is Greek. Prompts must say: «Απάντησε πάντα στα Ελληνικά.»
- Target device: Android tablet, Chrome, landscape 1280×800 CSS px. It must also render usable at 800×1280.
- Colours (CSS custom properties in `src/styles/theme.css`):

  | Variable | Value | Variable | Value |
  |---|---|---|---|
  | `--bg` | `#FBF7EF` | `--nora` | `#E3F0DF` |
  | `--ink` | `#2B2F45` | `--lulu` | `#FBE1EA` |
  | `--accent` | `#7B4FC9` | `--athena` | `#DDE9F8` |
  | `--lilac` | `#E6D9FA` | `--iris` | `#ECE3F8` |
  | `--pink-hl` | `#F9D3E3` | `--zoe` | `#FFE3D3` |
  | `--yellow-hl` | `#FFF0A8` | `--mia` | `#FFF4D6` |
  | `--green-pill` | `#CDEFC9` | `--wolfie` | `#FFF3B0` |
  | `--green-pill-border` | `#6BBF6A` | `--wolfie-ink` | `#B8692E` |
  | `--red` | `#D9453F` | `--green` | `#2E8B57` |

- UI font: Playpen Sans. Board fonts are set per tutor (Task 1 table).
- No Aha Board name, branding or artwork anywhere.

**AI and storage**
- AI: Gemini REST `https://generativelanguage.googleapis.com/v1beta`, key sent in header `x-goog-api-key`.
- Default model: the newest model id returned by `listModels()` that contains `flash-lite`. The user can pick
  another one in Settings.
- Retry policy:
  - HTTP 429 per-minute: wait the server's `retryDelay` (cap 60 s), then retry **once**.
  - HTTP 429 per-day: never retry.
  - Malformed JSON: retry once.
  - No other retries. Never loop.
- The key lives only in `localStorage["msb.geminiKey"]` and is trimmed on save. The model lives in
  `localStorage["msb.model"]`.
- Lessons, PDFs and ink are stored in IndexedDB database `msb`, version 1.

**Hosting**
- Static hosting only, no server. Vite `base: "/mystudyboard/"`.

## Review Focus

1. **Scanned PDF (images only) over the inline size limit.** pdf.js extracts no text. Show the Greek error
   `«Το PDF φαίνεται σκαναρισμένο και είναι πολύ μεγάλο. Δοκίμασε μικρότερο αρχείο.»`. Don't send an empty
   request. Test in Task 4.
2. **Daily free limit hit mid-lesson.**
   - The lesson pauses with the Greek daily-limit message and progress is saved.
   - Reopening the lesson the next day resumes at the same section and step.
   - Already-generated sections are not requested again.

   Tests in Task 8.
3. **Tablet has no Greek TTS voice, or speechSynthesis is missing.** Speak with `lang="el-GR"` on the default
   voice; if it errors, resolve after the estimated duration. Subtitles and writing still play. Test in Task 7.
4. **App closed or reloaded mid-lesson.** It resumes from the saved `progress` without regenerating saved
   sections. Test in Task 8.
5. **AI output with unknown `kind`, a missing `text`, or a `target` id that doesn't exist.**
   - Invalid actions are dropped.
   - A step with an empty `say` and no actions is dropped.
   - A section with zero valid steps triggers exactly one regeneration, then a Greek error.

   Tests in Task 3 and Task 8.

---

## File Structure

```
mystudyboard/
  index.html
  vite.config.ts
  vitest.config.ts
  playwright.config.ts
  package.json
  tsconfig.json
  .github/workflows/deploy.yml
  public/
    portraits/{nora,lulu,athena,iris,zoe,mia,wolfie,wolfie-hero}.webp
    icons/icon-192.png, icon-512.png
  tools/crop_portraits.py          # one-off crop/upscale from docs/reference-design.webp
  src/
    main.tsx                       # mounts <App/>
    app.tsx                        # screen router: setup | home | lesson | wolfie
    styles/theme.css, app.css
    data/tutors.ts                 # 6 tutors + Wolfie: copy, colours, fonts, voice params
    ai/gemini.ts                   # REST client, errors, retry policy, listModels
    ai/schema.ts                   # Gemini responseSchemas + validators/normalizers
    ai/prompts.ts                  # Greek prompt builders (pure strings)
    ai/tutorAi.ts                  # createPlan, generateSection, answerQuestion, explainItem, gradeAnswer, checkInk, wolfie*
    lesson/types.ts                # all shared data types
    lesson/sources.ts              # PDF -> Gemini parts (inline or extracted text)
    lesson/storage.ts              # IndexedDB access
    lesson/engine.ts               # playback state machine
    lesson/wolfie.ts               # Wolfie session state machine
    board/layout.ts                # pure flow layout
    board/board.ts                 # SVG render + animation + hit-testing
    board/ink.ts                   # student ink canvas, tools, export, correction marks
    speech/speech.ts               # TTS, duration estimate, recognition
    ui/SetupScreen.tsx, HomeScreen.tsx, LessonScreen.tsx, WolfieScreen.tsx
    ui/components/{TutorList,Hero,ChatPanel,Timeline,Toolbar,ItemMenu,QuestionBox,ErrorBanner}.tsx
    ui/strings.ts                  # every Greek UI string
  tests/
    unit/*.test.ts
    e2e/*.spec.ts
    fixtures/{lecture.pdf, plan.json, section0.json, section1.json, answer.json, grade.json, ink.json, wolfie-*.json}
```

---

### Task 1: Scaffold, theme, tutor data, portraits

**Files:**
- Create: `package.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `tsconfig.json`,
  `index.html`, `src/main.tsx`, `src/app.tsx`, `src/styles/theme.css`, `src/styles/app.css`,
  `src/data/tutors.ts`, `src/ui/strings.ts`, `tools/crop_portraits.py`, `public/portraits/*.webp`,
  `.gitignore`
- Test: `tests/unit/tutors.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type TutorId = "nora"|"lulu"|"athena"|"iris"|"zoe"|"mia"|"wolfie";
  export interface Tutor { id: TutorId; name: string; tagline: string; style: string /* prompt persona, Greek */;
    cardColor: string /* css var */; icon: string; portrait: string; boardFont: string; boardWeight: number;
    inkColor: string; voice: { pitch: number; rate: number; index: number }; isWolfie: boolean }
  export const TUTORS: Tutor[];            // order: nora, lulu, athena, iris, zoe, mia, wolfie
  export function tutorById(id: TutorId): Tutor;
  ```

Tutor values:

| id | tagline (card copy, verbatim from image) | font / weight | pitch / rate | voice index |
|---|---|---|---|---|
| nora | Ήρεμη και υπομονετική. Εξηγεί βήμα-βήμα. | Klee One 600 | 1.0 / 0.9 | 0 |
| lulu | Η κολλητή σου. Κάνει τη θεωρία ιστορία. | Playpen Sans 400 | 1.15 / 1.05 | 1 |
| athena | Επιστημονική και μεθοδική. Ιδανική για δύσκολες ασκήσεις. | Klee One 400 | 0.95 / 0.95 | 2 |
| iris | Οπτική διδασκαλία με σχήματα και χρώματα. | Playpen Sans 600 | 1.1 / 1.0 | 3 |
| zoe | Ενεργητική και αστεία. Με αξέχαστες παρομοιώσεις. | Zen Kurenaido 400 | 1.25 / 1.12 | 4 |
| mia | Σύντομη και ουσιαστική. Εστιάζει στα SOS των εξετάσεων. | Playpen Sans 300 | 1.0 / 1.1 | 5 |
| wolfie | Ο μαθητής σου! Του εξηγείς εσύ, σε διορθώνει και συμπληρώνει. | Playpen Sans 700 | 1.4 / 1.05 | 6 |

- Ink colours: tutors use `--ink`; Wolfie uses `--wolfie-ink`.
- Icons: ♡ ♡ ⚗ 🎨 ⚡ 🎯 🐾.

- [ ] **Step 1:** In `/home/user/mystudyboard`, run `git init` and `npm init -y`.
- [ ] **Step 2:** Install the dependencies.
  - Runtime: `preact roughjs pdfjs-dist idb @fontsource/playpen-sans @fontsource/klee-one @fontsource/zen-kurenaido`
  - Dev: `vite @preact/preset-vite typescript vitest fake-indexeddb @playwright/test vite-plugin-pwa jsdom`
  - Do **not** run `playwright install`. The config uses the preinstalled Chromium.
- [ ] **Step 3: Write the failing test** `tests/unit/tutors.test.ts`.
  - `TUTORS.length === 7`, the last one is `wolfie`, and it is the only one with `isWolfie`.
  - Every `voice.index` is unique.
  - `tutorById("athena").tagline === "Επιστημονική και μεθοδική. Ιδανική για δύσκολες ασκήσεις."`
- [ ] **Step 4:** Run `npx vitest run tests/unit/tutors.test.ts`. Expected: FAIL, the module is missing.
- [ ] **Step 5:** Implement `src/data/tutors.ts` with the table above.
  - Write each `style` persona in Greek from the design's teacher descriptions.
  - Wolfie's persona: a curious, playful pupil who checks understanding and gently corrects.
- [ ] **Step 6:** Write `tools/crop_portraits.py` (PIL, Lanczos upscale ×3, webp q90).
  - Input: `docs/reference-design.webp`.
  - Approximate boxes `(x0,y0,x1,y1)`:
    - nora `(8,50,80,122)`, lulu `(8,130,80,203)`, athena `(8,210,80,283)`, iris `(8,290,80,363)`
    - zoe `(8,370,80,443)`, mia `(8,450,80,523)`, wolfie `(8,530,80,610)`, wolfie-hero `(250,0,440,235)`
  - Open each output and adjust the boxes until each one is one clean face with no card text. Check visually with
    the Read tool.
  - Also write `public/icons/icon-192.png` and `icon-512.png` from `wolfie-hero` on `--bg`.
- [ ] **Step 7:** Set up the app shell.
  - Make `vite.config.ts` (preact preset, `base: "/mystudyboard/"`) and `index.html` (`lang="el"`).
  - Add theme CSS with the Global Constraints colours. Import the fonts.
  - `app.tsx` renders the placeholder `«MyStudyBoard»`.
  - Put the Vitest config in `vitest.config.ts` (environment `jsdom`).
- [ ] **Step 8:** Run `npx vitest run` and `npx vite build`. Expected: the tests pass and the build succeeds.
- [ ] **Step 9: Commit** with `chore: scaffold app, theme, tutors, portraits`.

---

### Task 2: Gemini REST client

**Files:**
- Create: `src/ai/gemini.ts`
- Test: `tests/unit/gemini.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type GeminiErrorCode = "bad_key"|"rate_limited_minute"|"rate_limited_day"|"network"|"too_large"|"blocked"|"bad_output"|"server";
  export class GeminiError extends Error { code: GeminiErrorCode; greek: string /* user-facing message */ }
  export type Part = { text: string } | { inline_data: { mime_type: string; data: string /* base64 */ } };
  export interface GeminiClient {
    generateJson<T>(req: { system: string; parts: Part[]; schema: object; temperature?: number }): Promise<T>;
    listModels(): Promise<string[]>;            // model ids supporting generateContent, e.g. "gemini-3.5-flash-lite"
    requestCount: number;                        // incremented per HTTP request sent
  }
  export function createGeminiClient(opts: { apiKey: string; model: string; fetchImpl?: typeof fetch;
    sleep?: (ms: number) => Promise<void> }): GeminiClient;
  export function pickDefaultModel(ids: string[]): string;   // newest id containing "flash-lite", else first "flash"
  ```

- [ ] **Step 1: Write the failing tests** (the fake `fetchImpl` records calls).
  - `sends key header and JSON config`:
    - URL ends `/models/M:generateContent`.
    - Header `x-goog-api-key: K`.
    - Body has `systemInstruction.parts[0].text`, `generationConfig.responseMimeType === "application/json"` and
      `generationConfig.responseSchema`.
  - `parses candidates[0].content.parts[0].text as JSON`.
  - `429 with RetryInfo 7s and quotaId containing PerMinute -> sleeps 7000 then retries once`.
    - On a second 429 it throws `rate_limited_minute`.
  - `429 with quotaId containing PerDay -> throws rate_limited_day without retry`. Exactly 1 fetch.
  - `400 API_KEY_INVALID -> bad_key`. `fetch rejects -> network`. `413 or "payload size" -> too_large`.
  - `invalid JSON text -> retries once, then bad_output`.
  - `pickDefaultModel(["gemini-2.5-flash","gemini-3.5-flash-lite","gemini-3.1-flash-lite"]) === "gemini-3.5-flash-lite"`
    (compare numeric versions).
  - Greek messages:

    | Code | Message |
    |---|---|
    | `bad_key` | «Το κλειδί Gemini δεν είναι σωστό. Έλεγξέ το στις Ρυθμίσεις.» |
    | `rate_limited_day` | «Έφτασες το δωρεάν όριο για σήμερα. Δοκίμασε ξανά αύριο ή άλλαξε μοντέλο στις Ρυθμίσεις.» |
    | `network` | «Δεν υπάρχει σύνδεση στο ίντερνετ.» |

- [ ] **Step 2:** Run `npx vitest run tests/unit/gemini.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `src/ai/gemini.ts`.
  - Read `error.details[]` for `@type` ending `RetryInfo` (`retryDelay` like `"7s"`) and `QuotaFailure`
    (`violations[].quotaId`). If there's no quota info, a 429 is treated as per-minute.
  - `listModels` uses `GET /v1beta/models?pageSize=200` and filters `supportedGenerationMethods` that include
    `generateContent`. It strips the `models/` prefix.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** with `feat: gemini REST client with error mapping and single retry`.

---

### Task 3: Lesson types, response schemas and validators

**Files:**
- Create: `src/lesson/types.ts`, `src/ai/schema.ts`
- Test: `tests/unit/schema.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  ```ts
  export type WriteKind = "title"|"text"|"label"|"bullet"|"formula"|"result";
  export type MarkKind = "underline"|"circle"|"box"|"highlight"|"arrow"|"brace";
  export interface WriteAction { kind: WriteKind; id: string; text: string; place: "below"|"right"; indent: 0|1|2|3 }
  export interface MarkAction { kind: MarkKind; target?: string; from?: string; to?: string; targets?: string[];
    color?: "yellow"|"pink"|"lilac"|"green" }
  export type BoardAction = WriteAction | MarkAction;
  export interface Step { say: string; board: BoardAction[] }
  export interface PlanSection { title: string; notes: string /* detailed Greek source notes, facts, formulas */ }
  export interface LessonPlan { title: string; sections: PlanSection[] }
  export interface SectionScript { steps: Step[]; checkQuestion: { question: string; expected: string } }
  export interface SubtitleEntry { t: number /* seconds since lesson start */; text: string; section: number;
    step: number; itemIds: string[]; who: "tutor"|"student"|"wolfie" }
  export interface Lesson { id: string; title: string; createdAt: number; tutorId: TutorId; sourceIds: string[];
    plan: LessonPlan; sections: (SectionScript|null)[]; history: SubtitleEntry[];
    progress: { section: number; step: number; done: boolean }; requests: number }
  export interface Stroke { tool: "pen"|"highlighter"; color: string; width: number; points: [number, number][] /* board units */ }
  export interface Correction { say: string; marks: { kind: "circle"|"strike"|"write"; box: [number,number,number,number]; text?: string }[] }
  export interface Grade { correct: boolean; step: Step }
  export interface WolfieFeedback { praise: string; missing: string[]; step: Step }
  ```
- Produces (`schema.ts`):
  - Response schemas: `PLAN_SCHEMA`, `SECTION_SCHEMA`, `STEP_SCHEMA`, `GRADE_SCHEMA`, `CORRECTION_SCHEMA`,
    `WOLFIE_Q_SCHEMA`, `WOLFIE_FB_SCHEMA`. These are OpenAPI-subset objects. Board actions use one flat object
    with optional fields, because the schema has no oneOf.
  - `normalizePlan(raw: unknown): LessonPlan`
  - `normalizeSection(raw: unknown, idPrefix: string): SectionScript`
  - `normalizeStep(raw: unknown, idPrefix: string, knownIds: Set<string>): Step | null`
  - `normalizeCorrection(raw: unknown): Correction`

- [ ] **Step 1: Write the failing tests.**
  - `drops action with unknown kind`.
  - `drops write action with empty text`.
  - `drops mark whose target is not a known id`. Known ids are the step's own write ids plus earlier steps' ids.
  - `prefixes ids` so ids stay unique across sections: `"a"` → `"s2-a"` for prefix `"s2"`, and mark targets are
    rewritten the same way.
  - `defaults place to "below" and clamps indent to 0..3`.
  - `drops step with empty say and no actions`.
  - `normalizeSection throws GeminiError("bad_output") when zero valid steps`.
  - `normalizePlan throws bad_output when no sections; trims to max 20 sections`.
  - `correction boxes are clamped to 0..1 and x0<=x1,y0<=y1`.
- [ ] **Step 2:** Run `npx vitest run tests/unit/schema.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement both files.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** with `feat: lesson types, gemini schemas, tolerant validators`.

---

### Task 4: PDF sources → Gemini parts

**Files:**
- Create: `src/lesson/sources.ts`
- Test: `tests/unit/sources.test.ts`, fixture `tests/fixtures/lecture.pdf`

**Fixture:** a 3-page Greek lecture on nitrogen removal (νιτροποίηση and απονιτροποίηση, as in the reference
image). Generate it with a script using reportlab and a Greek-capable font such as DejaVuSans. Keep the script in
`tools/make_fixture_pdf.py`.

**Interfaces:**
- Produces:
  ```ts
  export const INLINE_LIMIT_BYTES = 18 * 1024 * 1024;   // total across files in one request
  export async function filesToParts(files: { name: string; bytes: Uint8Array }[],
    extractText?: (bytes: Uint8Array) => Promise<string>): Promise<Part[]>;
  ```
  - If the total is at or under the limit, return one `inline_data` part (`application/pdf`) per file.
  - Otherwise send the largest files as extracted text (`{text: "Αρχείο: <name>\n<text>"}`) until the inline rest
    fits.
  - A file whose extracted text is under 200 chars throws a `GeminiError` with code `too_large` and the Greek text
    from Review Focus 1.
  - The default `extractText` uses pdfjs-dist with its worker set through `?url` import.

- [ ] **Step 1: Write the failing tests.**
  - `small files go inline as base64`: decode and compare bytes.
  - `over-limit file is sent as text via extractText`: use a fake bytes length of 19 MB and a stub extractor.
  - `over-limit file with empty text throws too_large with the scanned-PDF message`.
  - `extractText real: fixture lecture.pdf contains "Νιτροποίηση"`. Uses pdfjs in node with the legacy build.
- [ ] **Step 2:** Run `npx vitest run tests/unit/sources.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** with `feat: PDF to Gemini parts with text fallback`.

---

### Task 5: Tutor AI functions and Greek prompts

**Files:**
- Create: `src/ai/prompts.ts`, `src/ai/tutorAi.ts`
- Test: `tests/unit/tutorAi.test.ts`, fixtures `tests/fixtures/*.json` (these are also used by e2e)

**Interfaces:**
- Consumes: `GeminiClient` (Task 2), the schemas and normalizers (Task 3), `Tutor` (Task 1).
- Produces:
  ```ts
  export interface TutorAi {
    createPlan(parts: Part[], tutor: Tutor): Promise<LessonPlan>;
    generateSection(plan: LessonPlan, index: number, tutor: Tutor): Promise<SectionScript>;
    answerQuestion(q: { question: string; plan: LessonPlan; section: number; recent: string[]; tutor: Tutor; knownIds: Set<string>; idPrefix: string }): Promise<Step>;
    explainItem(q: { itemText: string; mode: "again"|"simpler"|"example"; plan: LessonPlan; section: number; tutor: Tutor; knownIds: Set<string>; idPrefix: string }): Promise<Step>;
    gradeAnswer(q: { question: string; expected: string; answer: string; tutor: Tutor; knownIds: Set<string>; idPrefix: string }): Promise<Grade>;
    checkInk(q: { png: Blob; context: string; tutor: Tutor }): Promise<Correction>;
    wolfieQuestions(plan: LessonPlan): Promise<string[]>;          // 3–5 questions
    wolfieFeedback(q: { question: string; answer: string; plan: LessonPlan; knownIds: Set<string>; idPrefix: string }): Promise<WolfieFeedback>;
    wolfieReport(q: { plan: LessonPlan; exchanges: { question: string; answer: string; missing: string[] }[] }): Promise<Step>;
  }
  export function createTutorAi(client: GeminiClient): TutorAi;
  ```

**Prompt content** (`prompts.ts`, Greek):
- The system prompt contains the tutor persona (`tutor.style`) and «Απάντησε πάντα στα Ελληνικά.».
- Board rules:
  - Short handwritten notes, not paragraphs. At most 60 characters per write item.
  - Use Unicode subscripts and superscripts for formulas (NH₄⁺).
  - At most 6 write items per step.
  - Use `label` + `place:"right"` chains like the reference image.
  - End each section with one `result` item.
- `createPlan`:
  - 4–12 sections in teaching order covering the whole material.
  - Each section's `notes` are 150–500 Greek words with every definition, formula and number from the source for
    that part.
- `generateSection`:
  - 4–10 steps; each `say` is 1–3 spoken sentences in the tutor's voice.
  - Includes one `checkQuestion`.
  - Sends only that section's `notes`, the plan titles and the persona. The PDF is **not** sent again.
- `checkInk`:
  - Sends the PNG as `inline_data` `image/png`.
  - Boxes are fractions of the image.
  - `write` marks carry the corrected text.

Steps:
- [ ] **Step 1: Write the failing tests.** A fake `GeminiClient` returns fixture JSON and records requests.
  - `createPlan sends parts and PLAN_SCHEMA; returns normalized plan`.
  - `generateSection sends notes of that section only` (the text contains section 1 notes, not section 2 notes)
    `and uses idPrefix "s<index>"`.
  - `answerQuestion includes question and last recent lines`.
  - `checkInk sends image/png inline_data`.
  - `system prompt contains tutor style and "Απάντησε πάντα στα Ελληνικά"`.
  - Wolfie: `wolfieQuestions returns 3..5 strings`.
- [ ] **Step 2:** Run `npx vitest run tests/unit/tutorAi.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement it. Write realistic Greek fixtures by hand from the fixture PDF content:
  - `plan.json` (3 sections)
  - `section0.json`, `section1.json`, `section2.json`
  - `answer.json`, `grade.json`, `ink.json`
  - `wolfie-questions.json`, `wolfie-feedback.json`, `wolfie-report.json`
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** with `feat: tutor AI functions and Greek prompts`.

---

### Task 6: Storage

**Files:**
- Create: `src/lesson/storage.ts`
- Test: `tests/unit/storage.test.ts` (import `fake-indexeddb/auto`)

**Interfaces:**
- Produces:
  ```ts
  export async function saveSource(name: string, bytes: Uint8Array): Promise<string /* id */>;
  export async function loadSource(id: string): Promise<{ name: string; bytes: Uint8Array }>;
  export async function saveLesson(l: Lesson): Promise<void>;
  export async function loadLesson(id: string): Promise<Lesson | undefined>;
  export async function listLessons(): Promise<Pick<Lesson,"id"|"title"|"createdAt"|"tutorId"|"progress">[]>; // newest first
  export async function deleteLesson(id: string): Promise<void>;        // also deletes its sources and ink
  export async function saveInk(lessonId: string, strokes: Stroke[]): Promise<void>;
  export async function loadInk(lessonId: string): Promise<Stroke[]>;
  export const settings: { getKey(): string|null; setKey(k: string): void; getModel(): string|null; setModel(m: string): void };
  ```
  - `Stroke` comes from `lesson/types.ts` (Task 3).

- [ ] **Step 1: Write the failing tests.**
  - `lesson round-trip keeps sections and progress`.
  - `listLessons newest first`.
  - `deleteLesson removes sources`.
  - `setKey trims whitespace and newlines`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement it with `idb`. Use DB `msb` v1 with stores `lessons`, `sources`, `ink`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** with `feat: IndexedDB storage and settings`.

---

### Task 7: Speech (TTS + recognition)

**Files:**
- Create: `src/speech/speech.ts`
- Test: `tests/unit/speech.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function estimateMs(text: string, rate: number): number;   // Math.max(1200, text.length / (14 * rate) * 1000)
  export interface Speaker { speak(text: string, tutor: Tutor): Promise<void>; stop(): void; pause(): void; resume(): void; muted: boolean }
  export function createSpeaker(synth?: SpeechSynthesis | undefined, sleep?: (ms:number)=>Promise<void>, speedFactor?: number): Speaker;
  export function createRecognizer(): { supported: boolean; listen(): Promise<string> } ;  // el-GR, single utterance
  ```
- Voice choice:
  - Greek voices are those whose `lang` starts with `el`. Pick `greek[tutor.voice.index % greek.length]`.
  - If there are none, use no voice but keep `lang = "el-GR"`.
  - Apply `pitch` and `rate` from the tutor.
- Fallback: if `synth` is undefined, muted, or `onerror` fires, wait `estimateMs(text, rate) * speedFactor` and
  resolve. It never rejects.
- `speedFactor`:
  - comes from the URL query `?speed=fast` (0.05), otherwise 1
  - is used by e2e
  - also scales board animation (Task 8 reads it through `getSpeedFactor()`, exported here)

Steps:
- [ ] **Step 1: Write the failing tests** with a fake synth that has a voices list.
  - `picks Greek voice by index modulo`.
  - `no Greek voices -> lang el-GR and no voice`.
  - `onerror resolves after estimate`.
  - `undefined synth resolves after estimate`.
  - `estimateMs("x".repeat(140), 1) === 10000`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** with `feat: Greek speech with graceful fallback`.

---

### Task 8: Board layout + renderer, and the lesson engine

These ship together. The engine's tests drive a fake board, and the renderer is verified through the engine in
e2e.

**Files:**
- Create: `src/board/layout.ts`, `src/board/board.ts`, `src/lesson/engine.ts`
- Test: `tests/unit/layout.test.ts`, `tests/unit/engine.test.ts`

**Interfaces:**
- Produces (`layout.ts`, pure):
  ```ts
  export interface Placed { id: string; kind: WriteKind; text: string; x: number; y: number; w: number; h: number }
  export function placeItems(prev: Placed[], items: WriteAction[], measure: (text: string, kind: WriteKind) => { w: number; h: number },
    width: number /* board content width, 1000 units */): Placed[];
  ```
  - Board space is a fixed 1000-unit width with unbounded height, and the SVG `viewBox` scales it.
  - `below`: x = 40 + indent × 60, y = bottom of the lowest previous item + 18.
  - `right`: x = right edge of the previous item + 36, same y. If it would pass `width` − 20, fall back to `below`.
  - `title` is centred.
- Produces (`board.ts`):
  ```ts
  export interface BoardStyle { font: string; weight: number; color: string }
  export interface BoardView {
    play(step: Step, durationMs: number, style: BoardStyle): Promise<string[] /* new item ids */>;
    flash(ids: string[]): void;                  // scroll into view + 1.5 s highlight
    onItemTap(cb: (id: string, text: string) => void): void;
    knownIds(): Set<string>;
    drawCorrection(c: Correction, region: DOMRect /* in board units */): void;
    clear(): void;
    load(steps: Step[], style: BoardStyle): void; // instant (no animation) redraw for resume
  }
  export function createBoard(svg: SVGSVGElement, scroller: HTMLElement): BoardView;
  ```
  - Text items: one SVG `<text>` per item. Characters are appended one at a time over `durationMs × 0.7`.
  - Write items in one step share the duration in proportion to their length.
  - Marks: roughjs `rc.path`/`ellipse`/`rectangle` with `roughness 1.2`, revealed with stroke-dashoffset over 400 ms
    × speedFactor.
  - Styles:
    - `label`: green pill (`--green-pill`, border `--green-pill-border`)
    - `title`: pink highlight stroke behind it
    - `result`: ★ and a pink highlight
    - `highlight`: a translucent marker rectangle behind the target in its `color`
    - `brace`: a curly brace to the left of the targets' bounding box
    - `arrow`: from the right or bottom edge of `from` to the nearest edge of `to`
  - It auto-scrolls to keep the newest item visible.
- Produces (`engine.ts`):
  ```ts
  export type EngineState = "idle"|"preparing"|"playing"|"paused"|"answering"|"asking"|"finished"|"error";
  export interface EngineEvents { state(s: EngineState): void; subtitle(e: SubtitleEntry): void; error(e: GeminiError): void;
    checkQuestion(q: string): void; progress(p: { section: number; sections: number; elapsedS: number }): void }
  export interface Engine {
    start(): Promise<void>; pause(): void; resume(): void;
    ask(question: string): Promise<void>;                 // pauses, answers (speaks+writes), resumes if was playing
    explain(itemId: string, mode: "again"|"simpler"|"example"): Promise<void>;
    answerCheck(answer: string): Promise<void>;           // grades current checkQuestion, then continues to next section
    skipCheck(): void;
    jumpTo(entry: SubtitleEntry): void;                   // board.flash(entry.itemIds); does not change progress
    lesson: Lesson;
  }
  export function createEngine(deps: { lesson: Lesson; ai: TutorAi; board: BoardView; speaker: Speaker; tutor: Tutor;
    save: (l: Lesson) => Promise<void>; on: EngineEvents; now?: () => number }): Engine;
  ```
- Engine rules:
  - Before playing section *i*, ensure `lesson.sections[i]` exists. Generate it if it's null, save, and add to
    `lesson.requests`.
  - While section *i* plays, start generating *i+1* in the background, but at most one request in flight.
  - Each step: `speaker.speak(say)` and `board.play(step, estimateMs(say))` together. Emit a `subtitle`. Advance
    `progress.step` and save.
  - At the end of a section, emit `checkQuestion` and wait for `answerCheck` or `skipCheck`.
  - After the last section: `progress.done = true`, state `finished`.
  - A `GeminiError` from generation sets state `error`, emits `error` and saves progress. Calling `start()` again
    retries from the same point.
  - A `bad_output` section is regenerated once before it errors.

Steps:
- [ ] **Step 1: Write the failing layout tests.**
  - `below places under lowest item with indent`.
  - `right places on same row`.
  - `right overflowing width wraps below`.
  - `title centered`.
- [ ] **Step 2: Write the failing engine tests** with a fake AI, a fake board (records `play` calls and returns ids)
  and a fake speaker (resolves immediately).
  - `plays all steps of all sections in order and finishes`.
  - `generates section only when null; saved sections are not regenerated after reload`. This is Review Focus 4:
    build a lesson with sections[0] filled and progress `{section:0, step:2}`. Start, and expect the first played
    step to be index 2 and `generateSection` never called for 0.
  - `prefetches next section while current plays (max one in flight)`.
  - `rate_limited_day during generation -> state error, progress saved, start() again resumes same section`. This is
    Review Focus 2.
  - `bad_output twice -> error with Greek message; once -> regenerated and plays`. This is Review Focus 5.
  - `ask() pauses, plays answer step, resumes`.
  - `answerCheck grades then continues to next section`.
  - `subtitle entries carry section, step, itemIds`.
- [ ] **Step 3:** Run `npx vitest run tests/unit/layout.test.ts tests/unit/engine.test.ts`. Expected: FAIL.
- [ ] **Step 4:** Implement `layout.ts`, then `engine.ts`, then `board.ts`. Measure text with an offscreen canvas
  `measureText` in the tutor font, at 34 units for `title`, 30 for `formula`, 24 for the others.
- [ ] **Step 5:** Run the tests. Expected: PASS.
- [ ] **Step 6: Commit** with `feat: board layout/renderer and lesson engine`.

---

### Task 9: Ink layer and board correction

**Files:**
- Create: `src/board/ink.ts`
- Test: `tests/unit/ink.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // Stroke is imported from lesson/types.ts (Task 3)
  export type InkTool = "pen"|"highlighter"|"eraser"|"none";
  export interface Ink { setTool(t: InkTool): void; undo(): void; clear(): void; strokes(): Stroke[]; load(s: Stroke[]): void;
    exportRegion(): Promise<{ png: Blob; region: DOMRect } | null>;   // null when no strokes
    onChange(cb: () => void): void }
  export function createInk(canvas: HTMLCanvasElement, toBoard: (clientX: number, clientY: number) => [number, number]): Ink;
  export function strokesBBox(strokes: Stroke[], pad: number): DOMRect | null;  // pure
  export function eraseAt(strokes: Stroke[], p: [number, number], radius: number): Stroke[];  // pure, removes touched strokes
  ```
  - Pointer events, so stylus and finger both draw. Pen: `--ink`, width 3. Highlighter: `--yellow-hl` at alpha 0.5,
    width 18.
  - With tool `none`, pointer events pass through to the board so items can be tapped.
  - `exportRegion` renders the strokes inside the bbox with 24 units of padding on white, at a maximum of 1024 px
    on the longest side.
- Correction mapping: `board.drawCorrection(c, region)` maps each 0–1 box into `region`.
  - `circle`: red rough ellipse.
  - `strike`: red line through the box.
  - `write`: green handwritten text placed to the right of the box, or below it if there's no room.

Steps:
- [ ] **Step 1: Write the failing tests.**
  - `strokesBBox pads and returns null for empty`.
  - `eraseAt removes only strokes within radius`.
  - `undo removes last stroke`.
  - `correction box mapping: [0.5,0,1,0.5] in region (100,200,400,100) -> x 300..500, y 200..250`. Export
    `mapBox(box, region)` from `board.ts` for this.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** with `feat: student ink layer and correction mapping`.

---

### Task 10: Setup screen, home screen, creating a lesson

**Files:**
- Create: `src/ui/SetupScreen.tsx`, `src/ui/HomeScreen.tsx`, `src/ui/components/TutorList.tsx`,
  `src/ui/components/Hero.tsx`, `src/ui/components/ErrorBanner.tsx`. Modify `src/app.tsx`, `src/ui/strings.ts`,
  `src/styles/app.css`.
- Test: `tests/e2e/setup-home.spec.ts`. The shared helper `tests/e2e/mockGemini.ts` routes
  `https://generativelanguage.googleapis.com/**` to the fixtures and counts requests.

**Behaviour:**
- **SetupScreen** is shown when there's no key.
  - Title «Καλώς ήρθες στο MyStudyBoard».
  - A Greek how-to:
    1. Άνοιξε το aistudio.google.com/apikey
    2. Συνδέσου με τον λογαριασμό Google
    3. Πάτησε «Create API key»
    4. Αντέγραψέ το και επικόλλησέ το εδώ
  - A privacy note: «Το κλειδί μένει μόνο σε αυτή τη συσκευή. Μην ανεβάζεις προσωπικά έγγραφα: στη δωρεάν χρήση η
    Google μπορεί να χρησιμοποιεί τα δεδομένα.»
  - A password input, and a button «Έλεγχος και συνέχεια» that calls `listModels`.
    - On success it saves the key and `pickDefaultModel`.
    - On failure it shows the `GeminiError.greek` text.
  - Reachable later from a ⚙ «Ρυθμίσεις» button on Home, with a model `<select>` and «Αλλαγή κλειδιού».
- **HomeScreen** layout follows the reference image:
  - Left `TutorList`: header «Διάλεξε τον καθηγητή σου», 7 cards in tutor colours, and a ✓ on the selected one.
  - Top `Hero` for the selected tutor:
    - large portrait (`wolfie-hero` for Wolfie, otherwise the upscaled portrait)
    - name, a tagline on a lilac stroke, and a sticky note
    - For a teacher, the note is «Μαζί της μπορείς:» with 5 ✓ lines: εξηγεί όλη τη διάλεξη / απαντά στις απορίες
      σου / σου κάνει ερωτήσεις / διορθώνει ό,τι γράφεις / γράφει ζωντανά στον πίνακα.
    - For Wolfie, it's the 6 lines from the image («Με τον Wolfie μπορείς:» … «Να έχεις τελική αναφορά
      κατανόησης»).
  - Centre card «Τα μαθήματά μου»:
    - an upload drop zone «Ανέβασε διαλέξεις (PDF)», `accept="application/pdf"` `multiple`
    - the chosen file names, and a title input defaulting to the first file name
    - a purple button «Έναρξη μαθήματος»
    - a list of saved lessons with progress «Ενότητα 2/6» or «Ολοκληρώθηκε», each with «Συνέχεια» and 🗑
  - With Wolfie selected, the button reads «Ξεκίνα με τον Wolfie». It needs a saved lesson to be chosen and goes to
    the Wolfie screen (Task 12).
- **Start flow** (with a teacher selected):
  - Save the sources.
  - Show a preparing overlay «Η <name> διαβάζει τη διάλεξη…» with the tutor portrait and a gentle animation.
  - Call `createPlan`, create the `Lesson` (`sections` filled with null), save it, and navigate to the lesson
    screen.
  - On an error, show the `ErrorBanner` with the Greek message and keep the files selected.

Steps:
- [ ] **Step 1: Write the failing e2e tests** at 1280×800 with `?speed=fast`.
  - `no key shows setup; bad key shows Greek error`: the mock returns 400 API_KEY_INVALID.
  - `valid key (with trailing spaces) proceeds to home`. Check that `localStorage msb.geminiKey` has no spaces.
  - `home shows 7 tutor cards with Greek taglines and selected check`.
  - `upload fixture PDF + Έναρξη -> exactly 1 generateContent request with application/pdf inline part -> lesson
    screen`.
  - `daily limit on createPlan shows the Greek daily-limit banner`.
  - `screenshot home at 1280×800 and at 800×1280`. Save the screenshots to `test-results/` and compare them by eye
    with `docs/reference-design.webp`, using the Read tool on both.
- [ ] **Step 2:** Run `npx playwright test tests/e2e/setup-home.spec.ts --trace off`. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the tests. Expected: PASS. Review the screenshots against the reference and fix obvious
  layout gaps.
- [ ] **Step 5: Commit** with `feat: setup, home and lesson creation`.

---

### Task 11: Lesson screen (full-screen board)

**Files:**
- Create: `src/ui/LessonScreen.tsx`, `src/ui/components/ChatPanel.tsx`, `src/ui/components/Timeline.tsx`,
  `src/ui/components/Toolbar.tsx`, `src/ui/components/ItemMenu.tsx`, `src/ui/components/QuestionBox.tsx`
- Test: `tests/e2e/lesson.spec.ts`

**Behaviour:**
- On entry, call `document.documentElement.requestFullscreen()`, ignoring failure. The board fills the viewport.
- **Top bar:**
  - ⏸/▶
  - an animated waveform while speaking
  - the lesson title
  - `mm:ss` elapsed and «Ενότητα i/n»
  - a small «AI: N αιτήματα» counter from `lesson.requests`
  - ← back to Home, which saves first
- **Left `Toolbar`** (vertical): ✋ (tap mode, `none`), ✏ pen, 🖍 highlighter, eraser, ↶ undo, and a «Έλεγξε»
  button. «Έλεγξε» runs `ink.exportRegion` → `ai.checkInk` → `board.drawCorrection`, then speaks `c.say`. With no
  strokes, it shows «Γράψε πρώτα κάτι στον πίνακα».
- **Right `ChatPanel`** slides over the board from 💬.
  - It opens automatically when the tutor asks a check question, and when an answer arrives.
  - Bubbles: tutor cream with portrait, student lilac.
  - Buttons: «Επανάληψη» replays the current step, «Σύνοψη» asks `ask("Κάνε μου μια σύντομη σύνοψη μέχρι εδώ")`,
    and «Επόμενη ερώτηση →» moves on via `skipCheck` or the next section.
- **`QuestionBox`** (bottom-right, always visible): text input, 🎤 if `createRecognizer().supported`, and send.
  - While the engine is waiting for a check answer, sending calls `answerCheck`. Otherwise it calls `ask`.
- **Bottom `Timeline`** «Τι ειπώθηκε στο μάθημα»:
  - Horizontal chips `mm:ss` plus the first 40 characters of each subtitle.
  - The current chip has a purple outline and «← Τρέχον σημείο».
  - Tapping a chip calls `engine.jumpTo`.
  - The current full subtitle is shown above the chips in a dark pill, as in ChatGPT's earlier prototype.
- **`ItemMenu`**: tapping a board item in ✋ mode opens a small menu with «Εξήγησέ το ξανά», «Πιο απλά»,
  «Δώσε παράδειγμα» and «Ρώτα κάτι γι' αυτό». The last one prefills the QuestionBox with «Για το "<text>": ».
- **Errors**: `ErrorBanner` with «Δοκίμασε ξανά», which calls `engine.start()`. The ink is saved on every change,
  debounced by 1 s.
- **Resume**: the board loads instantly from the history in `lesson.sections`, then continues.

Steps:
- [ ] **Step 1: Write the failing e2e tests** (mocked Gemini, `?speed=fast`, a seeded key).
  - `lesson plays: board gets title text from section0 fixture, subtitles appear, timeline chips grow`.
  - `check question appears in chat; typed answer -> grade bubble -> next section plays`.
  - `ask question mid-lesson -> answer step text appears on board -> lesson continues`.
  - `tap board item -> menu -> Πιο απλά -> explain request sent with mode simpler`.
  - `draw a stroke with pen + Έλεγξε -> request contains image/png -> red correction drawn (svg element with class
    correction)`.
  - `reload mid-lesson resumes without re-requesting section0`. Count requests through `mockGemini`.
  - `screenshot lesson at 1280×800` and compare it by eye with the board panel of the reference.
- [ ] **Step 2:** Run `npx playwright test tests/e2e/lesson.spec.ts --trace off`. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the tests. Expected: PASS. Review the screenshot.
- [ ] **Step 5: Commit** with `feat: full-screen lesson board with questions, corrections, timeline`.

---

### Task 12: Wolfie mode

**Files:**
- Create: `src/lesson/wolfie.ts`, `src/ui/WolfieScreen.tsx`
- Test: `tests/unit/wolfie.test.ts`, `tests/e2e/wolfie.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface WolfieSession { begin(): Promise<void>; submit(answer: string): Promise<void>; finish(): Promise<void>;
    state: "asking"|"listening"|"feedback"|"report"|"error" }
  export function createWolfieSession(deps: { plan: LessonPlan; ai: TutorAi; board: BoardView; speaker: Speaker;
    on: { message(m: { who: "wolfie"|"student"; text: string }): void; state(s: WolfieSession["state"]): void; error(e: GeminiError): void } }): WolfieSession;
  ```
- Flow:
  - `begin` calls `wolfieQuestions`, then asks question 1, spoken by Wolfie («Μπορείς να μου εξηγήσεις…»).
  - `submit(answer)` calls `wolfieFeedback`:
    - Wolfie speaks the praise and `step.say`, and plays `step` on the board in `--wolfie-ink`. The missing points
      are written as bullets under the label «Ξέχασες:».
    - Then the next question.
  - After the last question, or on `finish()`: `wolfieReport` plays a summary step titled «Τελική αναφορά
    κατανόησης».
- **The screen** reuses the lesson layout (board, ChatPanel, QuestionBox with 🎤, ink tools).
  - The top bar reads «Wolfie – Έλεγχος Κατανόησης».
  - A big Wolfie portrait sits in the chat header.
  - Ink answers: «Έλεγξε» sends the ink through `checkInk` with Wolfie as the tutor.

Steps:
- [ ] **Step 1: Write the failing tests.**
  - Unit:
    - `asks questions in order, feedback writes missing points as bullets, report after last`.
    - `daily limit -> error state with Greek message`.
  - E2e: `choose Wolfie on home + saved lesson -> question bubble -> typed answer -> "Ξέχασες:" appears on board`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** with `feat: Wolfie comprehension check mode`.

---

### Task 13: PWA, deploy workflow, Greek README

**Files:**
- Modify: `vite.config.ts` (vite-plugin-pwa)
- Create: `.github/workflows/deploy.yml`, `README.md`

**Details:**
- Manifest:
  - `name` «MyStudyBoard», `short_name` «StudyBoard», `lang` `el`
  - `display` `fullscreen`, `orientation` `landscape`
  - `theme_color` `#7B4FC9`, `background_color` `#FBF7EF`
  - the icons from Task 1
- Service worker: `generateSW` that precaches the app shell and fonts, and **never** caches
  `generativelanguage.googleapis.com`.
- Workflow: on push to `main`, run `npm ci`, `npx vitest run`, `npx vite build`, then deploy `dist` with
  `actions/upload-pages-artifact` and `actions/deploy-pages`.
- README (Greek):
  - what it is
  - how to get a free Gemini key
  - how to install it on the tablet: Chrome ⋮ → «Προσθήκη στην αρχική οθόνη»
  - a privacy note

Steps:
- [ ] **Step 1:** Add a test to `tests/e2e/setup-home.spec.ts`: `manifest is linked and service worker
  registers`, run with `vite preview`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the full suite: `npx vitest run && npx playwright test --trace off`. Expected: all pass.
- [ ] **Step 5: Commit** with `feat: installable PWA and GitHub Pages deploy`.

---

### Task 14: Real Gemini end-to-end run and fixes

This needs the owner's free Gemini key, requested through the secure credential form for host
`generativelanguage.googleapis.com` with header `x-goog-api-key`. It is never typed in chat.

- [ ] **Step 1:** Add `tests/e2e/real.spec.ts` (skipped unless `REAL_GEMINI=1`).
  - The page key is a dummy, because the proxy injects the real one.
  - Flow:
    1. setup
    2. upload `tests/fixtures/lecture.pdf`
    3. teach with Athena
    4. play section 0 to its check question
    5. ask one typed question
    6. Wolfie: one question and one answer
  - Assert that each AI response validates, Greek text appears on the board, and no error banner is shown.
- [ ] **Step 2:** Run `REAL_GEMINI=1 npx playwright test tests/e2e/real.spec.ts --trace off`. Record the request
  count and time.
- [ ] **Step 3:** Fix what the real output breaks: tune prompts and validators, and add each failure as a
  fixture-based unit test first.
- [ ] **Step 4:** Take screenshots at 1280×800 and review the board's handwriting quality and layout against the
  reference.
- [ ] **Step 5: Commit** with `fix: tune prompts and rendering against real Gemini output`.
