import { S } from "./strings";

export function LessonScreen(props: { lessonId: string; onHome: () => void }) {
  return (
    <main data-testid="lesson-screen">
      <button class="btn" onClick={props.onHome}>
        ← {S.home}
      </button>
    </main>
  );
}
