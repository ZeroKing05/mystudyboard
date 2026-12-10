import { S } from "../strings";

export function ErrorBanner(props: { message: string | null; onRetry?: () => void; onClose?: () => void }) {
  if (!props.message) return null;
  return (
    <div class="error-banner" role="alert">
      <span class="error-icon">⚠</span>
      <span class="error-text">{props.message}</span>
      {props.onRetry && (
        <button class="btn btn-small" onClick={props.onRetry}>
          {S.retry}
        </button>
      )}
      {props.onClose && (
        <button class="icon-btn" aria-label={S.close} onClick={props.onClose}>
          ✕
        </button>
      )}
    </div>
  );
}
