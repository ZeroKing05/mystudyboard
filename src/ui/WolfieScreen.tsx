import { useEffect, useRef, useState } from "preact/hooks";
import { GeminiError } from "../ai/gemini";
import type { InkTool } from "../board/ink";
import { tutorById } from "../data/tutors";
import { loadLesson, saveLesson } from "../lesson/storage";
import type { Lesson } from "../lesson/types";
import { createWolfieSession, type WolfieSession } from "../lesson/wolfie";
import { ChatPanel, type ChatMessage } from "./components/ChatPanel";
import { ErrorBanner } from "./components/ErrorBanner";
import { VoiceCard, VoiceNotice } from "./components/VoiceCard";
import { FullscreenButton } from "./components/FullscreenButton";
import { QuestionBox } from "./components/QuestionBox";
import { Toolbar } from "./components/Toolbar";
import { checkInk, useSurface } from "./LessonScreen";
import { S } from "./strings";

const TITLE = "Wolfie – Έλεγχος Κατανόησης";
const FINISH = "Τέλος — δείξε μου την αναφορά";

export function WolfieScreen(props: { lessonId: string; onHome: () => void }) {
  const wolfie = tutorById("wolfie");
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [state, setState] = useState<WolfieSession["state"]>("asking");
  const [error, setError] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [tool, setTool] = useState<InkTool>("none");
  const [checking, setChecking] = useState(false);
  const session = useRef<WolfieSession | null>(null);

  const { view, surface } = useSurface(props.lessonId, (s) => {
    void (async () => {
      const l = await loadLesson(props.lessonId);
      if (!l) return;
      setLesson(l);
      const ws = createWolfieSession({
        plan: l.plan,
        ai: s.ai,
        board: s.board,
        speaker: s.speaker,
        on: {
          message: (m) => setChat((c) => [...c, { who: m.who === "wolfie" ? "tutor" : "student", text: m.text }]),
          state: setState,
          error: (e) => setError(e.greek),
        },
      });
      session.current = ws;
      document.documentElement.requestFullscreen?.().catch(() => {});
      await s.speaker.ready;
      await ws.begin();
    })();
  }, () => setVoiceNotice(S.voicesSlow));

  useEffect(() => {
    surface.current?.ink.setTool(tool);
  }, [tool]);

  async function onCheck() {
    const s = surface.current;
    if (!s) return;
    setError(null);
    setChecking(true);
    try {
      const said = await checkInk(s, wolfie, lesson);
      if (said === null) setError(S.writeFirst);
      else if (said) {
        setChat((c) => [...c, { who: "tutor", text: said }]);
        void s.speaker.speak(said, wolfie);
      }
      if (lesson) await saveLesson(lesson);
    } catch (e) {
      setError(e instanceof GeminiError ? e.greek : String(e));
    } finally {
      setChecking(false);
    }
  }

  const base = import.meta.env.BASE_URL;
  return (
    <main class="lesson wolfie-mode" data-testid="wolfie-screen">
      <header class="lesson-top">
        <button class="icon-btn" aria-label={S.home} title={S.home} onClick={() => (surface.current?.speaker.stop(), props.onHome())}>
          ← <span class="sr-label">{S.home}</span>
        </button>
        <span class="wolfie-badge">🐾</span>
        <h1 class="lesson-title-bar">{TITLE}</h1>
        <span class="lesson-meta">{lesson?.title ?? ""}</span>
        <FullscreenButton />
      </header>
      <div class="lesson-body chat-open">
        <Toolbar tool={tool} onTool={setTool} onUndo={() => surface.current?.ink.undo()} onCheck={onCheck} checking={checking} />
        <div class="board-wrap">{view}</div>
        <ChatPanel
          open
          tutor={wolfie}
          messages={chat}
          onClose={props.onHome}
          header={
            <>
              <img class="wolfie-chat-hero" src={`${base}portraits/wolfie-hero.webp`} alt="Wolfie" />
              <b>
                Wolfie
                <br />
                <span class="hint">{S.wolfieTagline}</span>
              </b>
            </>
          }
          actions={[{ label: FINISH, onClick: () => void session.current?.finish(), disabled: state === "report" || state === "feedback" }]}
        />
      </div>
      <div class="lesson-float">
        <VoiceCard onReady={() => void surface.current?.speaker.refresh()} />
        <VoiceNotice message={voiceNotice} onClose={() => setVoiceNotice(null)} />
        <ErrorBanner message={error} onClose={() => setError(null)} />
        <QuestionBox
          value={answer}
          onInput={setAnswer}
          onSend={(t) => void session.current?.submit(t)}
          answering={state === "listening"}
          disabled={state !== "listening"}
        />
      </div>
    </main>
  );
}
