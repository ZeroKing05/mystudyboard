import { useEffect, useState } from "preact/hooks";
import { packStore } from "../../voice/appSpeaker";
import { engineFiles } from "../../voice/ortWasm";
import type { PackStatus } from "../../voice/pack";
import { S } from "../strings";

const LATER_KEY = "msb-voices-later";
const base = import.meta.env.BASE_URL;

/** Download size in MB from the published manifest and the speech engine (≈190 if it can't be read). */
function usePackMb(): number {
  const [mb, setMb] = useState(190);
  useEffect(() => {
    fetch(`${base}voices/manifest.json`)
      .then((r) => r.json())
      // the pack plus the speech engine it runs on: everything the tap downloads
      .then((m: { totalBytes: number }) => setMb(Math.round((m.totalBytes + engineFiles().reduce((a, f) => a + f.bytes, 0)) / 1e6)))
      .catch(() => {});
  }, []);
  return mb;
}

/** Shared download flow: progress in percent, or a Greek error. */
function useDownload(onDone: () => void) {
  const [pct, setPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    const store = packStore();
    if (!store) return;
    setError(null);
    setPct(0);
    try {
      await store.download((done, total) => setPct(Math.floor((100 * done) / total)));
      setPct(null);
      onDone();
    } catch (e) {
      setPct(null);
      setError((e as Error).message);
    }
  };
  return { pct, error, start };
}

/** Offered on a lesson until the voices are on the device or the student says «Όχι τώρα». */
export function VoiceCard(props: { onReady: () => void }) {
  const [show, setShow] = useState(false);
  const mb = usePackMb();
  const dl = useDownload(() => {
    setShow(false);
    props.onReady();
  });
  useEffect(() => {
    const store = packStore();
    if (!store || localStorage.getItem(LATER_KEY)) return;
    void store.status().then((s) => setShow(s !== "ready"));
  }, []);
  if (!show) return null;
  return (
    <div class="voice-card" data-testid="voice-card">
      <span class="voice-icon" aria-hidden="true">🔊</span>
      {dl.pct === null ? (
        <>
          <span class="voice-text">{dl.error ?? S.voicesOffer(mb)}</span>
          <button class="btn btn-small btn-primary" onClick={() => void dl.start()}>
            {dl.error ? S.retry : S.voicesDownload}
          </button>
          <button
            class="btn btn-small"
            onClick={() => {
              localStorage.setItem(LATER_KEY, "1");
              setShow(false);
            }}
          >
            {S.voicesNotNow}
          </button>
        </>
      ) : (
        <>
          <span class="voice-text">{S.voicesDownloading(dl.pct)}</span>
          <progress max={100} value={dl.pct} />
        </>
      )}
    </div>
  );
}

/** Says once that this device is too slow and the device voice speaks instead. */
export function VoiceNotice(props: { message: string | null; onClose: () => void }) {
  if (!props.message) return null;
  return (
    <div class="voice-card" role="status">
      <span class="voice-text">{props.message}</span>
      <button class="icon-btn" aria-label={S.close} onClick={props.onClose}>
        ✕
      </button>
    </div>
  );
}

/** Settings: «Φυσικές φωνές: ενεργές/ανενεργές», download or delete, test page, credits. */
export function VoiceSettings() {
  const [status, setStatus] = useState<PackStatus | null>(null);
  const mb = usePackMb();
  const refresh = () => void packStore()?.status().then(setStatus);
  const dl = useDownload(refresh);
  useEffect(refresh, []);
  const store = packStore();
  const label = status === "ready" ? S.voicesOn : status === "partial" ? S.voicesPartial : S.voicesOff;
  return (
    <section class="voice-settings" data-testid="voice-settings">
      <div>
        <b>{S.voicesTitle}:</b> <span data-testid="voice-status">{status ? label : "…"}</span>
      </div>
      {store && (
        <div class="row">
          {dl.pct !== null ? (
            <span>{S.voicesDownloading(dl.pct)}</span>
          ) : status === "ready" ? (
            <button
              class="btn btn-small"
              onClick={() => {
                localStorage.removeItem(LATER_KEY);
                void store.remove().then(refresh);
              }}
            >
              {S.voicesDelete}
            </button>
          ) : (
            <button class="btn btn-small btn-primary" onClick={() => void dl.start()}>
              {S.voicesOffer(mb)}
            </button>
          )}
          <a class="btn btn-small btn-outline" href={`${base}voice-test.html`} target="_blank" rel="noopener">
            {S.voicesTest}
          </a>
        </div>
      )}
      {dl.error && <span class="error-text">{dl.error}</span>}
      <small>{S.voicesCredits}</small>
    </section>
  );
}
