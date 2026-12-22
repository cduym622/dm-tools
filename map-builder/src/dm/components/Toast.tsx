import { useStore } from "../store";

export function Toast() {
  const toast = useStore((s) => s.toast);
  if (!toast) return null;
  return (
    <div key={toast.id} className={`toast ${toast.tone === "error" ? "error" : ""}`} role="status" aria-live="polite">
      {toast.text}
    </div>
  );
}
