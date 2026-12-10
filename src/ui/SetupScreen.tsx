import { useState } from "preact/hooks";
import { createGeminiClient, GeminiError, pickDefaultModel } from "../ai/gemini";
import { settings } from "../lesson/storage";
import { S } from "./strings";
import { ErrorBanner } from "./components/ErrorBanner";

export function SetupScreen(props: { onDone: () => void; onCancel?: () => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check(e: Event) {
    e.preventDefault();
    const k = key.trim();
    if (!k) return;
    setBusy(true);
    setError(null);
    try {
      const models = await createGeminiClient({ apiKey: k, model: "" }).listModels();
      settings.setKey(k);
      settings.setModel(pickDefaultModel(models));
      props.onDone();
    } catch (err) {
      setError(err instanceof GeminiError ? err.greek : String(err));
    } finally {
      setBusy(false);
    }
  }

  const base = import.meta.env.BASE_URL;
  return (
    <main class="setup">
      <form class="setup-card" onSubmit={check}>
        <img class="setup-wolfie" src={`${base}portraits/wolfie-hero.webp`} alt="" />
        <h1>{S.welcome}</h1>
        <p>{S.setupIntro}</p>
        <ol class="setup-steps">
          {S.setupSteps.map((s, i) =>
            i === 0 ? (
              <li key={s}>
                Άνοιξε το{" "}
                <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
                  aistudio.google.com/apikey
                </a>
              </li>
            ) : (
              <li key={s}>{s}</li>
            ),
          )}
        </ol>
        <label class="field">
          <span>{S.keyLabel}</span>
          <input
            type="password"
            autoComplete="off"
            value={key}
            onInput={(e) => setKey((e.target as HTMLInputElement).value)}
            placeholder="AIza…"
          />
        </label>
        <ErrorBanner message={error} />
        <div class="row">
          {props.onCancel && (
            <button type="button" class="btn btn-outline" onClick={props.onCancel}>
              {S.close}
            </button>
          )}
          <button class="btn btn-primary" type="submit" disabled={busy || !key.trim()}>
            {busy ? S.checking : S.keyCheck}
          </button>
        </div>
        <p class="privacy">🔒 {S.privacy}</p>
      </form>
    </main>
  );
}
