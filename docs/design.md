# MyStudyBoard — Design

Date: 2026-12-10 · Status: approved by owner 2026-12-10

## 1. Intent

A free, Greek-language AI tutor whiteboard, like Aha Board. You upload your lecture PDFs, pick a teacher, and the
teacher teaches the whole lecture on a full-screen whiteboard. She writes by hand, letter by letter, and talks at
the same time. You can interrupt with questions at any moment. You can write on the board yourself and get
corrected. At the end, Wolfie checks what you understood.

It is for the owner and a few friends, mainly on an Android tablet (Lenovo) in landscape.

**Why it exists:** Aha Board costs money and isn't in Greek. Earlier attempts (built with ChatGPT, up to "MyStudyBoard
2.2") looked right but never taught anything. The in-browser AI (WebLLM) never loaded on the tablet ("Failed to
fetch", endless "typing…").

**Success:** you open a link on the tablet, upload a real lecture, press Start, and a lesson actually plays from
beginning to end in Greek, writing and speaking. Questions get real answers.

## 2. Goals

1. **Lectures in.** Upload one or more PDFs per lesson, including long ones, with no manual splitting.
2. **Six female teachers.** Each has her own personality and teaching style, colour, handwriting and voice
   setting (names, personalities and design in §5).
3. **Live board.** Opens full screen on Start. Text appears in handwriting, letter by letter. Underlines, circles,
   arrows, boxes and simple diagrams draw stroke by stroke, timed to the spoken explanation.
4. **Speech and subtitles.** The teacher speaks Greek while she writes. Each spoken sentence is added to a
   subtitle strip and a scrollable history. Tapping an earlier subtitle jumps the board back to what was written
   at that moment.
5. **Interrupt and ask.** Type or speak a question at any time. The lesson pauses, the teacher answers by speaking
   and writing, then continues.
6. **The teacher asks you questions.** At the end of each section she asks a short check question. You answer by
   typing, speaking or writing on the board, and she gives feedback.
7. **Tap anything on the board** to get a menu: explain again, explain more simply, give an example, ask about this.
8. **You write on the board** (pen, highlighter, eraser, undo). Press **Check**; the teacher marks corrections in
   red on top of your writing (circles, strike-throughs, the right version next to it) and explains them out loud.
9. **Wolfie** (brown-and-black wolfdog, German-shepherd look) is the final exercise. He asks you to explain the
   material to him and asks follow-up questions. Then he tells you what was right, adds what you left out to the
   board, and explains it.
10. **Saved lessons.** Generated lessons are kept on the device, so replaying one costs no AI requests.
11. **Works for friends.** Each person uses their own free Gemini key (see §4), entered once on their device.
    A Greek step-by-step screen explains how to get one.

## 3. Non-goals (this version)

- A Play Store app. Instead it installs to the home screen as a web app (PWA), with its own icon and full screen.
  Play Store packaging is possible later but costs a $25 developer fee.
- Accounts, or syncing between devices.
- Six truly different voices. The tablet's Greek voices are limited (often 1–2), so the teachers differ by voice
  where the device has several, and otherwise by pitch and speed. (Later added: see `docs/superpowers/specs/2026-12-10-voices-design.md`.)
- Correcting live while you write. Correction happens when you press Check.
- AI that runs on the tablet itself.

## 4. Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| A. Page on claude.ai using Claude | No key, no extra cost; but use counts against the owner's Claude plan and friends would need Claude accounts | Rejected by owner: others must not use her usage |
| **B. Free static website, each person brings their own free Gemini key** | €0 for everyone; ~2 min setup per person; daily free-tier limits per key; Google may use free-tier data | **Chosen** |
| C. Owner pays one shared key behind a small server | No setup for friends; costs ~€0.05–0.20 per lecture and grows with use | Rejected: cost |
| D. AI running on the tablet (WebLLM) | Free, but it failed on the tablet and is weak in Greek | Rejected: already failed |

## 5. What has been decided

**Language:** all of the interface and all teaching is in Greek.

**Look (locked in the ChatGPT conversation):**
- soft pastel colours on a cream background, with a handwritten feel
- left column: the teachers
- centre: a large board
- right: questions, chat and corrections
- bottom: timeline and subtitles
- buttons for repeat, summary and next question
- landscape-first. During a lesson the board goes full screen and the side panels slide in on demand.
- **Reference image:** `docs/reference-design.webp` (960×640), supplied by the owner and approved as the look.

**Left column**
- "Διάλεξε τον καθηγητή σου" header with a graduation-cap icon.
- One card per tutor: painted portrait, handwritten name with a small icon, two-line description.
- Card backgrounds: Nora sage green ♡, Lulu pink ♡, Athena blue (flask), Iris lavender (palette), Zoe peach ⚡,
  Mia cream (target), Wolfie yellow (paw, ✓ when selected).

**Top: hero area for the selected tutor**
- Large portrait and a big handwritten name.
- Tagline on a lilac highlighter stroke, and a paragraph with highlighted keywords.
- A pinned sticky-note checklist.

**Centre: board panel (white rounded card)**
- Top bar: pause, audio waveform, lesson title, time (03:27 / 06:10).
- Vertical toolbar on the left: pen, highlighter, eraser, shape, image, text.
- Board content: title on a pink highlight, labels in green pills with arrows, curly braces grouping bullet notes,
  yellow highlights, circled results, and a ★ final-result line on a pink highlight.

**Right: chat panel**
- Avatar bubbles: tutor's are cream, yours are lilac.
- Buttons: Επανάληψη and Σύνοψη (outlined), Επόμενη ερώτηση → (filled purple).

**Bottom: "Τι ειπώθηκε στο μάθημα" timeline**
- Timestamped chips; the current one has a purple outline and the label "← Τρέχον σημείο".

**Overall style**
- Purple accent, handwritten font for UI text too, doodles (hearts, sparkles).

**Portraits:** cut from the reference image and upscaled, since it is the owner's own approved artwork.

**Teachers:**

| Name | Personality |
|---|---|
| Nora | calm, patient; breaks everything into small steps |
| Lulu | your best friend; explains theory like a story or gossip |
| Athena | scientific, methodical; good for hard exercises |
| Iris | visual; teaches with colours, shapes and diagrams |
| Zoe | energetic and funny; memorable comparisons |
| Mia | short and to the point; focuses on exam essentials |

**Wolfie:** brown with a black back, upright ears, a playful expression. He is a pupil you teach, not a teacher.

**AI:** Google Gemini API, called straight from the browser with the user's own key. The key is stored only on that
device. Default to the cheapest "Flash-Lite" class model to stay within free daily limits; a setting allows a
stronger model.

**Hosting:** a static site on GitHub Pages (owner's GitHub account), costing €0.

## 6. How it works (guidance for the builder)

- **PDF handling.** Gemini reads PDFs natively, including diagrams.
  - The app sends each PDF once and gets back a lesson plan: sections, each with key points and the page range.
  - It then generates each section's board script just before it plays, so the lesson starts fast and long
    lectures need no splitting.
  - If a PDF is too large to send inline, it uses the Files API or extracts text with pdf.js. A per-request size
    check decides which.
  - A typical lecture is about 1 plan request plus 1 request per section (roughly 6–12), plus questions.
- **Board script.**
  - The AI returns strict JSON steps: what to say, plus board actions (write text or formula, underline, circle,
    box, arrow between items, simple diagram, highlight an earlier item).
  - Items have ids, so later steps can point at them. The app, not the AI, decides positions with a flowing
    layout, so the AI never places things by coordinates.
  - Invalid JSON is retried once, then shown as a plain step.
- **Writing and speaking in sync.**
  - Writing speed is matched to the length of the spoken sentence.
  - Text reveals glyph by glyph; shapes draw with hand-drawn strokes (e.g. rough.js style).
- **Voice:** the browser's built-in speech (Web Speech API, `el-GR`), with a different voice, pitch and rate per
  teacher. If speech is unavailable, subtitles still drive the timing.
  Superseded by on-device natural voices (Pocket TTS Greek), with the device voices as fallback:
  see `docs/superpowers/specs/2026-12-10-voices-design.md`.
- **Spoken questions:** browser speech recognition in Greek where available (Chrome on Android); otherwise typing only.
- **Board corrections:** a picture of the board is sent to Gemini, which returns corrections with approximate boxes in
  0–1 coordinates. These are drawn on top in red, with a spoken explanation.
- **Handwriting fonts** (all free, Greek-capable):
  - Playpen Sans (several weights)
  - Klee One
  - Zen Kurenaido

  Each teacher gets her own font and weight, and they are self-hosted. Wolfie's additions to the board use their
  own colour.
- **Storage:** lessons, PDFs and history are kept on the device in IndexedDB; the key is kept in localStorage.
- **Free-tier limits:**
  - If the daily limit is hit, show a clear Greek message: "you've reached today's free limit, try again tomorrow
    or switch model".
  - Never retry in a loop.
  - Show roughly how many requests a lesson used.
- **Illustrations:** teacher and Wolfie portraits come from the owner's reference image (see §5). No Aha Board
  branding or artwork.

## 7. Anti-goals (failure even if it "works")

- A pretty app that doesn't actually teach: the earlier versions failed this way.
- Needing a server, a paid account, or the owner's own usage for friends to use it.
- Copying Aha Board's name, branding or artwork.
- Error messages that only make sense to a programmer.

## 8. Testing

- Automated browser tests at tablet size (1280×800 landscape), with a fake AI for the full flow: upload, plan,
  play, question, check, Wolfie.
- At least one real end-to-end run against Gemini with a real Greek lecture PDF before handing over. This needs a
  Gemini key for testing.
- The owner's final check is on the Lenovo tablet.

## 9. Left to the builder

- Framework and libraries (keep it a static build).
- Exact prompts and JSON schema.
- Layout algorithm and animation details.
- Voice assignment per device.
- Which exact Gemini model names to use: check what the API lists at runtime.
