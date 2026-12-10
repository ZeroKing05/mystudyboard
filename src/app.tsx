import { useState } from "preact/hooks";
import type { TutorId } from "./data/tutors";
import { settings } from "./lesson/storage";
import { HomeScreen } from "./ui/HomeScreen";
import { LessonScreen } from "./ui/LessonScreen";
import { SetupScreen } from "./ui/SetupScreen";
import { WolfieScreen } from "./ui/WolfieScreen";

type Screen = { name: "setup" } | { name: "home" } | { name: "lesson"; id: string } | { name: "wolfie"; id: string };

const TUTOR_KEY = "msb.tutor";

export function App() {
  const [screen, setScreen] = useState<Screen>(settings.getKey() ? { name: "home" } : { name: "setup" });
  const [tutorId, setTutorId] = useState<TutorId>((localStorage.getItem(TUTOR_KEY) as TutorId) || "nora");
  const selectTutor = (id: TutorId) => {
    localStorage.setItem(TUTOR_KEY, id);
    setTutorId(id);
  };
  const home = () => setScreen({ name: "home" });

  switch (screen.name) {
    case "setup":
      return <SetupScreen onDone={home} onCancel={settings.getKey() ? home : undefined} />;
    case "lesson":
      return <LessonScreen lessonId={screen.id} onHome={home} onWolfie={(id) => setScreen({ name: "wolfie", id })} />;
    case "wolfie":
      return <WolfieScreen lessonId={screen.id} onHome={home} />;
    default:
      return (
        <HomeScreen
          tutorId={tutorId}
          onSelectTutor={selectTutor}
          onOpenLesson={(id) => setScreen({ name: "lesson", id })}
          onOpenWolfie={(id) => setScreen({ name: "wolfie", id })}
          onChangeKey={() => setScreen({ name: "setup" })}
        />
      );
  }
}
