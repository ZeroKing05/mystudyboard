import { useEffect, useRef } from "preact/hooks";
import type { Tutor } from "../../data/tutors";
import { S } from "../strings";

export interface ChatMessage {
  who: "tutor" | "student";
  text: string;
}

export function ChatPanel(props: {
  open: boolean;
  tutor: Tutor;
  messages: ChatMessage[];
  onClose: () => void;
  actions?: Array<{ label: string; onClick: () => void; primary?: boolean; disabled?: boolean }>;
  header?: preact.ComponentChildren;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [props.messages.length, props.open]);
  return (
    <aside class={`chat-panel${props.open ? " open" : ""}`} data-testid="chat" aria-hidden={props.open ? "false" : "true"}>
      <div class="chat-head">
        {props.header ?? (
          <>
            <img class="bubble-avatar" src={props.tutor.portrait} alt="" />
            <b>{props.tutor.name}</b>
          </>
        )}
        <button class="icon-btn" aria-label={S.close} onClick={props.onClose}>
          ✕
        </button>
      </div>
      <div class="chat-list" ref={list}>
        {props.messages.map((m, i) => (
          <div key={i} class={`bubble ${m.who === "student" ? "student" : props.tutor.isWolfie ? "wolfie" : "tutor"}`}>
            {m.who === "tutor" ? (
              <img class="bubble-avatar" src={props.tutor.portrait} alt="" />
            ) : (
              <span class="bubble-avatar you">🙂</span>
            )}
            <p>
              <b>{m.who === "tutor" ? props.tutor.name : S.you}:</b> {m.text}
            </p>
          </div>
        ))}
      </div>
      {props.actions && (
        <div class="chat-actions">
          {props.actions.map((a) => (
            <button key={a.label} class={`btn btn-small${a.primary ? " btn-primary" : ""}`} onClick={a.onClick} disabled={a.disabled}>
              {a.label}
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}
