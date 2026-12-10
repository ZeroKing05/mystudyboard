import { S } from "../strings";

export type ExplainMode = "again" | "simpler" | "example";

export function ItemMenu(props: {
  at: { x: number; y: number; text: string } | null;
  onExplain: (mode: ExplainMode, text: string) => void;
  onAsk: (text: string) => void;
  onClose: () => void;
}) {
  if (!props.at) return null;
  const { x, y, text } = props.at;
  const left = Math.min(x, window.innerWidth - 230);
  const top = Math.min(y + 8, window.innerHeight - 200);
  return (
    <div class="menu-backdrop" onClick={props.onClose}>
      <div class="item-menu" style={{ left: `${left}px`, top: `${top}px` }} onClick={(e) => e.stopPropagation()} role="menu">
        <div class="item-menu-title">«{text.length > 30 ? `${text.slice(0, 30)}…` : text}»</div>
        <button onClick={() => props.onExplain("again", text)}>🔁 {S.explainAgain}</button>
        <button onClick={() => props.onExplain("simpler", text)}>🧸 {S.simpler}</button>
        <button onClick={() => props.onExplain("example", text)}>💡 {S.example}</button>
        <button onClick={() => props.onAsk(text)}>❓ {S.askAbout}</button>
      </div>
    </div>
  );
}
