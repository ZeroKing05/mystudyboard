import { useEffect, useRef, useState } from "preact/hooks";
import { GeminiError, createGeminiClient } from "../ai/gemini";
import { tutorById, type TutorId } from "../data/tutors";
import { filesToParts } from "../lesson/sources";
import { deleteLesson, listLessons, saveLesson, saveSource, settings } from "../lesson/storage";
import type { Lesson } from "../lesson/types";
import { makeAi } from "../services";
import { ErrorBanner } from "./components/ErrorBanner";
import { VoiceSettings } from "./components/VoiceCard";
import { Hero } from "./components/Hero";
import { TutorList } from "./components/TutorList";
import { S } from "./strings";

type Summary = Awaited<ReturnType<typeof listLessons>>[number];

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const stripPdf = (name: string) => name.replace(/\.pdf$/i, "");

export function HomeScreen(props: {
  tutorId: TutorId;
  onSelectTutor: (id: TutorId) => void;
  onOpenLesson: (id: string) => void;
  onOpenWolfie: (lessonId: string) => void;
  onChangeKey: () => void;
}) {
  const tutor = tutorById(props.tutorId);
  const [files, setFiles] = useState<File[]>([]);
  const [title, setTitle] = useState("");
  const [lessons, setLessons] = useState<Summary[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wolfieLesson, setWolfieLesson] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = () => listLessons().then(setLessons);
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    if (lessons.length && !wolfieLesson) setWolfieLesson(lessons[0].id);
  }, [lessons]);

  function pick(list: FileList | null) {
    const pdfs = Array.from(list ?? []).filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    if (!pdfs.length) return;
    setFiles(pdfs);
    setTitle((t) => t || stripPdf(pdfs[0].name));
    setError(null);
  }

  async function start() {
    if (!files.length) {
      setError(S.noPdf);
      return;
    }
    setPreparing(true);
    setError(null);
    try {
      const src = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
      const parts = await filesToParts(src);
      const plan = await makeAi().createPlan(parts, tutor);
      const sourceIds = await Promise.all(src.map((s) => saveSource(s.name, s.bytes)));
      const lesson: Lesson = {
        id: newId(),
        title: title.trim() || plan.title,
        createdAt: Date.now(),
        tutorId: tutor.id,
        sourceIds,
        plan,
        sections: plan.sections.map(() => null),
        history: [],
        progress: { section: 0, step: 0, done: false },
        requests: 1,
      };
      await saveLesson(lesson);
      setFiles([]);
      setTitle("");
      props.onOpenLesson(lesson.id);
    } catch (e) {
      setError(e instanceof GeminiError ? e.greek : `Κάτι πήγε στραβά: ${String((e as Error)?.message ?? e)}`);
    } finally {
      setPreparing(false);
    }
  }

  async function remove(id: string) {
    if (!confirm(S.confirmRemove)) return;
    await deleteLesson(id);
    if (wolfieLesson === id) setWolfieLesson(null);
    await refresh();
  }

  const progressText = (l: Summary) => {
    if (l.progress.done) return S.completed;
    return S.sectionOf(l.progress.section + 1, l.sectionCount);
  };

  return (
    <div class="home">
      <TutorList selected={props.tutorId} onSelect={props.onSelectTutor} />
      <div class="home-main">
        <div class="home-top">
          <Hero tutor={tutor} />
          <button class="icon-btn settings-btn" aria-label={S.settings} title={S.settings} onClick={() => setShowSettings(true)}>
            ⚙
          </button>
        </div>
        <div class="home-middle">
          <section class="card lessons-card">
            <h2 class="card-title">
              <span class="hl-pink">{S.myLessons}</span>
            </h2>
            {tutor.isWolfie ? (
              <p class="hint">{S.chooseLessonForWolfie}</p>
            ) : (
              <div class="new-lesson">
                <button
                  class={`dropzone${files.length ? " has-files" : ""}`}
                  onClick={() => fileInput.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    pick(e.dataTransfer?.files ?? null);
                  }}
                >
                  <span class="dz-icon">📄</span>
                  <span class="dz-title">{S.upload}</span>
                  {files.length ? (
                    <span class="dz-files">
                      {files.map((f) => (
                        <span key={f.name} class="file-chip">
                          {f.name}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span class="dz-hint">{S.uploadHint}</span>
                  )}
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  hidden
                  onChange={(e) => pick((e.target as HTMLInputElement).files)}
                />
                <div class="row">
                  <input
                    class="title-input"
                    aria-label={S.lessonTitle}
                    placeholder={S.lessonTitle}
                    value={title}
                    onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
                  />
                  <button class="btn btn-primary" onClick={start} disabled={preparing}>
                    {S.start} →
                  </button>
                </div>
              </div>
            )}
            <ErrorBanner message={error} onClose={() => setError(null)} />
            <ul class="lesson-list">
              {!lessons.length && <li class="hint">{S.noLessons}</li>}
              {lessons.map((l) => (
                <li
                  key={l.id}
                  data-testid="lesson-row"
                  class={`lesson-row${tutor.isWolfie && wolfieLesson === l.id ? " chosen" : ""}`}
                  onClick={() => tutor.isWolfie && setWolfieLesson(l.id)}
                >
                  <img class="mini-portrait" src={tutorById(l.tutorId).portrait} alt="" />
                  <span class="lesson-title">{l.title}</span>
                  <span class={`lesson-progress${l.progress.done ? " done" : ""}`}>{progressText(l)}</span>
                  {!tutor.isWolfie && (
                    <button class="btn btn-small btn-outline" onClick={() => props.onOpenLesson(l.id)}>
                      {S.continue}
                    </button>
                  )}
                  <button class="icon-btn" aria-label={S.remove} title={S.remove} onClick={(e) => (e.stopPropagation(), remove(l.id))}>
                    🗑
                  </button>
                </li>
              ))}
            </ul>
            {tutor.isWolfie && (
              <button
                class="btn btn-primary"
                disabled={!wolfieLesson}
                onClick={() => wolfieLesson && props.onOpenWolfie(wolfieLesson)}
              >
                {S.startWolfie} 🐾
              </button>
            )}
          </section>
          <section class="card chat-preview">
            <div class="bubble tutor">
              <img class="bubble-avatar" src={tutor.portrait} alt="" />
              <p>
                <b>{tutor.name}:</b> {tutor.isWolfie ? S.greetingWolfie : S.greeting(tutor.name)}
              </p>
            </div>
          </section>
        </div>
        <section class="timeline home-timeline">
          <span class="timeline-label">📋 {S.recent}</span>
          <div class="chips">
            {lessons.slice(0, 6).map((l) => (
              <button key={l.id} class="chip" onClick={() => (tutor.isWolfie ? setWolfieLesson(l.id) : props.onOpenLesson(l.id))}>
                <span class="chip-time">{new Date(l.createdAt).toLocaleDateString("el-GR")}</span>
                <span class="chip-text">{l.title}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
      {preparing && (
        <div class="overlay" role="status">
          <div class="overlay-card">
            <img class="bounce" src={tutor.portrait} alt="" />
            <p class="overlay-title">{S.preparing(tutor.name)}</p>
            <p class="hint">{S.preparingHint}</p>
            <div class="dots">
              <span />
              <span />
              <span />
            </div>
          </div>
        </div>
      )}
      {showSettings && <SettingsDialog onClose={() => setShowSettings(false)} onChangeKey={props.onChangeKey} />}
    </div>
  );
}

function SettingsDialog(props: { onClose: () => void; onChangeKey: () => void }) {
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState(settings.getModel() ?? "");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    createGeminiClient({ apiKey: settings.getKey() ?? "", model: "" })
      .listModels()
      .then((m) => setModels(m.filter((x) => /gemini/.test(x) && !/(tts|image|audio|live|embedding)/i.test(x))))
      .catch((e) => setError(e instanceof GeminiError ? e.greek : String(e)));
  }, []);
  return (
    <div class="overlay" onClick={props.onClose}>
      <div class="overlay-card settings" onClick={(e) => e.stopPropagation()}>
        <h2>⚙ {S.settings}</h2>
        <label class="field">
          <span>{S.model}</span>
          <select
            value={model}
            onChange={(e) => {
              const v = (e.target as HTMLSelectElement).value;
              setModel(v);
              settings.setModel(v);
            }}
          >
            {[model, ...models.filter((m) => m !== model)].filter(Boolean).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <p class="hint">{S.modelHint}</p>
        <ErrorBanner message={error} />
        <VoiceSettings />
        <div class="row">
          <button class="btn btn-outline" onClick={props.onChangeKey}>
            {S.changeKey}
          </button>
          <button class="btn btn-primary" onClick={props.onClose}>
            {S.close}
          </button>
        </div>
      </div>
    </div>
  );
}
