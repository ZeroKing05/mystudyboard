import { useMemo, useState } from "preact/hooks";
import { createRecognizer } from "../../speech/speech";
import { S } from "../strings";

export function QuestionBox(props: {
  value: string;
  onInput: (v: string) => void;
  onSend: (text: string) => void;
  answering: boolean;
  disabled?: boolean;
}) {
  const rec = useMemo(() => createRecognizer(), []);
  const [listening, setListening] = useState(false);
  const submit = (e: Event) => {
    e.preventDefault();
    const t = props.value.trim();
    if (!t) return;
    props.onSend(t);
    props.onInput("");
  };
  async function listen() {
    setListening(true);
    try {
      const t = await rec.listen();
      if (t) props.onInput(props.value ? `${props.value} ${t}` : t);
    } catch {
      /* microphone refused or unavailable */
    } finally {
      setListening(false);
    }
  }
  return (
    <form class={`question-box${props.answering ? " answering" : ""}`} onSubmit={submit}>
      <input
        aria-label={S.askPlaceholder}
        placeholder={listening ? S.listening : props.answering ? S.answerPlaceholder : S.askPlaceholder}
        value={props.value}
        onInput={(e) => props.onInput((e.target as HTMLInputElement).value)}
      />
      {rec.supported && (
        <button type="button" class={`icon-btn${listening ? " active" : ""}`} aria-label={S.mic} title={S.mic} onClick={listen}>
          🎤
        </button>
      )}
      <button type="submit" class="btn btn-primary btn-small" aria-label={S.send} disabled={props.disabled || !props.value.trim()}>
        ➤
      </button>
    </form>
  );
}
