import { useEffect, useRef, useState } from "preact/hooks";
import { GeminiError } from "../ai/gemini";
import type { TutorAi } from "../ai/tutorAi";
import { createBoard, type BoardView } from "../board/board";
import { createInk, type Ink, type InkTool } from "../board/ink";
import { tutorById, type Tutor } from "../data/tutors";
import { createEngine, type Engine, type EngineState } from "../lesson/engine";
import { loadInk, loadLesson, saveInk, saveLesson } from "../lesson/storage";
import type { Lesson, SubtitleEntry } from "../lesson/types";
import { makeAi } from "../services";
import { getSpeedFactor } from "../speech/speech";
import { appSpeaker, type AppSpeaker } from "../voice/appSpeaker";
import { ChatPanel, type ChatMessage } from "./components/ChatPanel";
import { ErrorBanner } from "./components/ErrorBanner";
import { FullscreenButton } from "./components/FullscreenButton";
import { ItemMenu } from "./components/ItemMenu";
import { QuestionBox } from "./components/QuestionBox";
import { mmss, Timeline } from "./components/Timeline";
import { Toolbar } from "./components/Toolbar";
import { VoiceCard, VoiceNotice } from "./components/VoiceCard";
import { S } from "./strings";

/** Shared board + ink surface used by the lesson and Wolfie screens. */
export interface Surface {
  board: BoardView;
  ink: Ink;
  speaker: AppSpeaker;
  ai: TutorAi;
}

export function useSurface(
  lessonId: string,
  onReady: (s: Surface) => void | (() => void),
  onVoiceSlow: () => void = () => {},
) {
  const slowRef = useRef(onVoiceSlow);
  slowRef.current = onVoiceSlow;
  const svgRef = useRef<SVGSVGElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const surface = useRef<Surface | null>(null);

  useEffect(() => {
    const svg = svgRef.current!;
    const scroller = scrollRef.current!;
    const canvas = canvasRef.current!;
    const board = createBoard(svg, scroller);
    const ink = createInk(canvas, (cx, cy) => {
      const r = svg.getBoundingClientRect();
      const k = 1000 / r.width;
      return [(cx - r.left) * k, (cy - r.top) * k];
    });
    const fit = () => {
      const r = svg.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.style.width = `${r.width}px`;
      canvas.style.height = `${r.height}px`;
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      ink.redraw();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(svg);
    fit();
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    ink.onChange(() => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => void saveInk(lessonId, ink.strokes()), 1000);
    });
    void loadInk(lessonId).then((s) => ink.load(s));
    const speaker = appSpeaker(getSpeedFactor(), () => slowRef.current());
    surface.current = { board, ink, speaker, ai: makeAi() };
    const cleanup = onReady(surface.current);
    return () => {
      ro.disconnect();
      clearTimeout(saveTimer);
      void saveInk(lessonId, ink.strokes());
      speaker.dispose();
      surface.current = null;
      if (typeof cleanup === "function") cleanup();
    };
  }, [lessonId]);

  const view = (
    <div class="board-scroller" ref={scrollRef}>
      <div class="board-sheet">
        <svg ref={svgRef} class="board-svg" data-testid="board" xmlns="http://www.w3.org/2000/svg" />
        <canvas ref={canvasRef} class="ink-canvas" data-testid="ink" />
      </div>
    </div>
  );
  return { view, surface };
}

/** Checks the student's ink: exports it, asks the AI, draws corrections. Returns the spoken text. */
export async function checkInk(s: Surface, tutor: Tutor, lesson: Lesson | null): Promise<string | null> {
  const exp = await s.ink.exportRegion();
  if (!exp) return null;
  const context = lesson
    ? lesson.history
        .filter((h) => h.who === "tutor")
        .slice(-3)
        .map((h) => h.text)
        .join(" ")
    : "";
  if (lesson) lesson.requests++;
  const c = await s.ai.checkInk({ png: exp.png, context, tutor });
  s.board.drawCorrection(c, exp.region);
  return c.say;
}

export function LessonScreen(props: { lessonId: string; onHome: () => void; onWolfie?: (id: string) => void }) {
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [state, setState] = useState<EngineState>("idle");
  const [entries, setEntries] = useState<SubtitleEntry[]>([]);
  const [current, setCurrent] = useState("");
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [tool, setTool] = useState<InkTool>("none");
  const [question, setQuestion] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [section, setSection] = useState(0);
  const [, force] = useState(0);
  const engineRef = useRef<Engine | null>(null);
  const lastPointer = useRef({ x: 0, y: 0 });
  const replyPending = useRef(false);

  const tutor = tutorById(lesson?.tutorId ?? "nora");

  const { view, surface } = useSurface(props.lessonId, (s) => {
    let cancelled = false;
    void (async () => {
      const l = await loadLesson(props.lessonId);
      if (!l || cancelled) return;
      setLesson(l);
      setEntries([...l.history]);
      setSection(l.progress.section);
      const t = tutorById(l.tutorId);
      const engine = createEngine({
        lesson: l,
        ai: s.ai,
        board: s.board,
        speaker: s.speaker,
        tutor: t,
        save: saveLesson,
        on: {
          state: (st) => {
            setState(st);
            force((n) => n + 1);
          },
          subtitle: (e) => {
            setEntries((xs) => [...xs, e]);
            if (e.who !== "student") setCurrent(e.text);
            if (e.who === "tutor" && replyPending.current) {
              replyPending.current = false;
              setChat((c) => [...c, { who: "tutor", text: e.text }]);
              setChatOpen(true);
            }
          },
          error: (e) => setError(e.greek),
          checkQuestion: (q) => {
            setChat((c) => [...c, { who: "tutor", text: q }]);
            setChatOpen(true);
          },
          progress: (p) => {
            setElapsed(p.elapsedS);
            setSection(p.section);
            force((n) => n + 1);
          },
        },
      });
      engineRef.current = engine;
      s.board.onItemTap((_id, text) => setMenu({ ...lastPointer.current, text }));
      document.documentElement.requestFullscreen?.().catch(() => {});
      // know which voice speaks before the first line, so the voice doesn't change after it
      await s.speaker.ready;
      if (cancelled) return;
      await engine.start();
    })();
    return () => {
      cancelled = true;
      engineRef.current?.pause();
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    };
  }, () => setVoiceNotice(S.voicesSlow));

  useEffect(() => {
    surface.current?.ink.setTool(tool);
  }, [tool]);

  useEffect(() => {
    const id = setInterval(() => {
      if (engineRef.current?.state === "playing") setElapsed((e) => e + 1);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const engine = engineRef.current;
  const asking = state === "asking";

  async function sendText(text: string) {
    if (!engine) return;
    setError(null);
    setChat((c) => [...c, { who: "student", text }]);
    setChatOpen(true);
    replyPending.current = true;
    if (engine.state === "asking") await engine.answerCheck(text);
    else await engine.ask(text);
    setLesson({ ...engine.lesson });
  }

  async function onCheck() {
    const s = surface.current;
    if (!s) return;
    setError(null);
    setChecking(true);
    try {
      const said = await checkInk(s, tutor, lesson);
      if (said === null) {
        setError(S.writeFirst);
        return;
      }
      if (said) {
        setChat((c) => [...c, { who: "tutor", text: said }]);
        setChatOpen(true);
        void s.speaker.speak(said, tutor);
      }
      if (lesson) await saveLesson(lesson);
    } catch (e) {
      setError(e instanceof GeminiError ? e.greek : String(e));
    } finally {
      setChecking(false);
    }
  }

  async function goHome() {
    engine?.pause();
    surface.current?.speaker.stop();
    if (lesson) await saveLesson(lesson);
    props.onHome();
  }

  const playing = state === "playing" || state === "preparing" || state === "answering";
  const n = lesson?.plan.sections.length ?? 0;

  return (
    <main
      class="lesson"
      data-testid="lesson-screen"
      onPointerDownCapture={(e) => (lastPointer.current = { x: e.clientX, y: e.clientY })}
    >
      <header class="lesson-top">
        <button class="icon-btn" aria-label={S.home} title={S.home} onClick={goHome}>
          ← <span class="sr-label">{S.home}</span>
        </button>
        <button
          class="icon-btn play-btn"
          aria-label={state === "paused" ? S.play : S.pause}
          onClick={() => (state === "paused" ? engine?.resume() : engine?.pause())}
          disabled={!engine || state === "finished" || state === "error"}
        >
          {state === "paused" ? "▶" : "⏸"}
        </button>
        <div class={`wave${playing ? " on" : ""}`} aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} style={{ animationDelay: `${(i % 5) * 0.12}s` }} />
          ))}
        </div>
        <h1 class="lesson-title-bar">{lesson?.title ?? ""}</h1>
        <span class="lesson-meta">
          {mmss(elapsed)} · {S.sectionShort(Math.min(section + 1, n || 1), n || 1)} ·{" "}
          <span class="hint">{S.requests(lesson?.requests ?? 0)}</span>
        </span>
        <img class="top-avatar" src={tutor.portrait} alt={tutor.name} />
        <FullscreenButton />
        <button class={`icon-btn${chatOpen ? " active" : ""}`} aria-label={S.chat} title={S.chat} onClick={() => setChatOpen((o) => !o)}>
          💬
        </button>
      </header>
      <div class={`lesson-body${chatOpen ? " chat-open" : ""}`}>
        <Toolbar
          tool={tool}
          onTool={setTool}
          onUndo={() => surface.current?.ink.undo()}
          onCheck={onCheck}
          checking={checking}
        />
        <div class="board-wrap">
          {view}
          {state === "preparing" && <div class="board-status">⏳ {S.preparingSection}</div>}
          {state === "finished" && (
            <div class="board-status done">
              {S.finished}
              {props.onWolfie && (
                <button class="btn btn-small btn-primary" onClick={() => props.onWolfie!(props.lessonId)}>
                  {S.goWolfie}
                </button>
              )}
            </div>
          )}
        </div>
        <ChatPanel
          open={chatOpen}
          tutor={tutor}
          messages={chat}
          onClose={() => setChatOpen(false)}
          actions={[
            { label: `↻ ${S.repeat}`, onClick: () => void engine?.replayCurrent() },
            { label: `☰ ${S.summary}`, onClick: () => void sendText(S.summaryQuestion) },
            { label: S.nextQuestion, onClick: () => engine?.skipCheck(), primary: true, disabled: !asking },
          ]}
        />
      </div>
      <div class="lesson-float">
        <VoiceCard onReady={() => void surface.current?.speaker.refresh()} />
        <VoiceNotice message={voiceNotice} onClose={() => setVoiceNotice(null)} />
        <ErrorBanner
          message={error}
          onRetry={state === "error" ? () => (setError(null), void engine?.start()) : undefined}
          onClose={() => setError(null)}
        />
        <QuestionBox value={question} onInput={setQuestion} onSend={(t) => void sendText(t)} answering={asking} disabled={!engine} />
      </div>
      <Timeline entries={entries} current={current} onJump={(e) => engine?.jumpTo(e)} />
      <ItemMenu
        at={menu}
        onClose={() => setMenu(null)}
        onExplain={(mode, text) => {
          setMenu(null);
          replyPending.current = true;
          void engine?.explain(text, mode);
        }}
        onAsk={(text) => {
          setMenu(null);
          setQuestion(S.askAboutPrefix(text));
        }}
      />
    </main>
  );
}
