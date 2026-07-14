import { useEffect, type ReactNode } from "react";

interface ModalProps {
  children: ReactNode;
  description?: string;
  onClose: () => void;
  title: string;
  width?: "small" | "medium" | "large";
}

export function Modal({
  children,
  description,
  onClose,
  title,
  width = "medium",
}: ModalProps) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-layer" role="presentation">
      <button
        aria-label="Pencereyi kapat"
        className="modal-backdrop"
        onClick={onClose}
        type="button"
      />
      <section
        aria-describedby={description ? "modal-description" : undefined}
        aria-labelledby="modal-title"
        aria-modal="true"
        className={`modal modal--${width}`}
        role="dialog"
      >
        <header className="modal__header">
          <div>
            <h2 id="modal-title">{title}</h2>
            {description ? (
              <p id="modal-description">{description}</p>
            ) : null}
          </div>
          <button
            aria-label="Kapat"
            className="icon-button modal__close"
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
