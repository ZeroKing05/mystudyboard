import type { SubtitleEntry } from "../../lesson/types";
import { S } from "../strings";

export const mmss = (t: number) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

export function Timeline(props: { entries: SubtitleEntry[]; current: string; onJump: (e: SubtitleEntry) => void }) {
  const chips = props.entries.filter((e) => e.who !== "student" && e.text);
  const last = chips.length - 1;
  return (
    <footer class="lesson-bottom">
      <div class="subtitle" data-testid="subtitle" aria-live="polite">
        {props.current}
      </div>
      <section class="timeline">
        <span class="timeline-label">📋 {S.said}</span>
        <div
          class="chips"
          ref={(el) => {
            if (el) el.scrollLeft = el.scrollWidth;
          }}
        >
          {chips.map((e, i) => (
            <button key={i} data-testid="timeline-chip" class={`chip${i === last ? " current" : ""}`} onClick={() => props.onJump(e)}>
              <span class="chip-time">
                {mmss(e.t)} {i === last && <b class="current-label">{S.currentPoint}</b>}
              </span>
              <span class="chip-text">{e.text.length > 40 ? `${e.text.slice(0, 40)}…` : e.text}</span>
            </button>
          ))}
        </div>
      </section>
    </footer>
  );
}
