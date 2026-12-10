import type { Tutor } from "../../data/tutors";
import { S } from "../strings";

export function Hero(props: { tutor: Tutor }) {
  const t = props.tutor;
  const base = import.meta.env.BASE_URL;
  const portrait = t.isWolfie ? `${base}portraits/wolfie-hero.webp` : t.portrait;
  const list = t.isWolfie ? S.wolfieCanList : S.teacherCanList;
  return (
    <section class="hero" data-testid="hero">
      <img class={`hero-portrait${t.isWolfie ? " wolfie" : ""}`} src={portrait} alt={t.name} />
      <div class="hero-text">
        <h1 class="hero-name">
          {t.name} <span class="hero-icon">{t.icon}</span>
        </h1>
        <p class="hero-tagline">
          <span class="hl-lilac">{t.isWolfie ? S.wolfieTagline : t.tagline}</span>
        </p>
        <p class="hero-about">{t.isWolfie ? S.wolfieAbout : S.teacherAbout(t.name)}</p>
      </div>
      <div class="sticky-note">
        <span class="pin" aria-hidden="true">📌</span>
        <h3>{t.isWolfie ? S.wolfieCan : S.teacherCan}</h3>
        <ul>
          {list.map((x) => (
            <li key={x}>
              <span class="check">☑</span> {x}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
