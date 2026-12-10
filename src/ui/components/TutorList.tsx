import { TUTORS, type TutorId } from "../../data/tutors";
import { S } from "../strings";

export function TutorList(props: { selected: TutorId; onSelect: (id: TutorId) => void }) {
  return (
    <aside class="tutor-list">
      <h2 class="tutor-list-title">
        <span aria-hidden="true">🎓</span> <span class="hl-yellow">{S.chooseTutor}</span>
      </h2>
      <div class="tutor-cards">
        {TUTORS.map((t) => {
          const on = t.id === props.selected;
          return (
            <button
              key={t.id}
              data-testid="tutor-card"
              class={`tutor-card${on ? " selected" : ""}`}
              style={{ background: t.cardColor }}
              aria-pressed={on ? "true" : "false"}
              onClick={() => props.onSelect(t.id)}
            >
              <img class="tutor-portrait" src={t.portrait} alt="" />
              <span class="tutor-text">
                <span class="tutor-name">
                  {t.name} <span class="tutor-icon">{t.icon}</span>
                </span>
                <span class="tutor-tagline">{t.tagline}</span>
              </span>
              {on && <span class="tutor-check">✓</span>}
            </button>
          );
        })}
      </div>
    </aside>
  );
}
