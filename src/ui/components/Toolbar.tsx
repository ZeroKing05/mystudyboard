import type { InkTool } from "../../board/ink";
import { S } from "../strings";

const TOOLS: Array<{ id: InkTool; icon: string; label: string }> = [
  { id: "none", icon: "✋", label: S.toolHand },
  { id: "pen", icon: "✏️", label: S.toolPen },
  { id: "highlighter", icon: "🖍️", label: S.toolHighlighter },
  { id: "eraser", icon: "🧽", label: S.toolEraser },
];

export function Toolbar(props: { tool: InkTool; onTool: (t: InkTool) => void; onUndo: () => void; onCheck: () => void; checking: boolean }) {
  return (
    <nav class="toolbar">
      {TOOLS.map((t) => (
        <button
          key={t.id}
          class={`icon-btn tool${props.tool === t.id ? " active" : ""}`}
          aria-label={t.label}
          aria-pressed={props.tool === t.id ? "true" : "false"}
          title={t.label}
          onClick={() => props.onTool(t.id)}
        >
          {t.icon}
        </button>
      ))}
      <button class="icon-btn tool" aria-label={S.undo} title={S.undo} onClick={props.onUndo}>
        ↶
      </button>
      <button class="btn btn-small btn-primary check-btn" onClick={props.onCheck} disabled={props.checking}>
        {props.checking ? "…" : S.check}
      </button>
    </nav>
  );
}
