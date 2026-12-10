import { useEffect, useState } from "preact/hooks";
import { S } from "../strings";

/** Toggles full screen from a tap (browsers only allow it right after a user gesture). */
export function FullscreenButton() {
  const [full, setFull] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  if (!document.documentElement.requestFullscreen) return null;
  const label = full ? S.exitFullscreen : S.fullscreen;
  return (
    <button
      class="icon-btn"
      aria-label={label}
      title={label}
      onClick={() =>
        void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})
      }
    >
      {full ? "🗗" : "⛶"}
    </button>
  );
}
