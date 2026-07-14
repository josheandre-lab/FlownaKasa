import { useEffect } from "react";
import { Icon } from "./Icon";

interface ToastProps {
  kind: "success" | "error";
  message: string;
  onDismiss: () => void;
}

export function Toast({ kind, message, onDismiss }: ToastProps) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 4_500);
    return () => window.clearTimeout(timer);
  }, [onDismiss]);

  return (
    <div className={`toast toast--${kind}`} role="status">
      <Icon name={kind === "success" ? "check" : "alert"} size={20} />
      <span>{message}</span>
      <button aria-label="Bildirimi kapat" onClick={onDismiss} type="button">
        ×
      </button>
    </div>
  );
}
