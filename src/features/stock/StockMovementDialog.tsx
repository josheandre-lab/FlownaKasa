import { useState, type FormEvent } from "react";
import { Modal } from "../../components/Modal";
import type { Product, StockMovementInput, StockMovementType } from "../../domain/types";
import { parseCurrencyToCents, parseQuantityToMilli } from "../../lib/formatters";
import { backend } from "../../services/backend";

interface StockMovementDialogProps {
  onClose: () => void;
  onSaved: (product: Product) => void;
  product: Product;
}

export function StockMovementDialog({
  onClose,
  onSaved,
  product,
}: StockMovementDialogProps) {
  const [movementType, setMovementType] =
    useState<StockMovementType>("PURCHASE");
  const [quantity, setQuantity] = useState("1");
  const [unitCost, setUnitCost] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      const quantityMilli = parseQuantityToMilli(quantity);
      if (quantityMilli <= 0) {
        throw new Error("Miktar sıfırdan büyük olmalı.");
      }
      const positiveMovement =
        movementType === "PURCHASE" || movementType === "ADJUSTMENT_PLUS";
      const input: StockMovementInput = {
        productUid: product.uid,
        movementType,
        quantityDeltaMilli: positiveMovement ? quantityMilli : -quantityMilli,
        idempotencyKey:
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(unitCost.trim()
          ? { unitCostCents: parseCurrencyToCents(unitCost) }
          : {}),
      };
      setSaving(true);
      onSaved(await backend.recordStockMovement(input));
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Stok hareketi kaydedilemedi.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      description={`${product.name} • ${product.barcode}`}
      onClose={onClose}
      title="Stok hareketi ekle"
      width="small"
    >
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Hareket türü</span>
          <select
            onChange={(event) =>
              setMovementType(event.target.value as StockMovementType)
            }
            value={movementType}
          >
            <option value="PURCHASE">Alış / stok girişi</option>
            <option value="SUPPLIER_RETURN">Tedarikçiye iade</option>
            <option value="ADJUSTMENT_PLUS">Sayım fazlası / düzeltme +</option>
            <option value="ADJUSTMENT_MINUS">Sayım eksiği / düzeltme −</option>
          </select>
        </label>
        <label className="field">
          <span>Miktar</span>
          <input
            autoFocus
            inputMode="decimal"
            onChange={(event) => setQuantity(event.target.value)}
            value={quantity}
          />
        </label>
        <label className="field">
          <span>Birim maliyet (TL, isteğe bağlı)</span>
          <input
            inputMode="decimal"
            onChange={(event) => setUnitCost(event.target.value)}
            placeholder="0,00"
            value={unitCost}
          />
        </label>
        <label className="field">
          <span>Açıklama</span>
          <textarea
            maxLength={300}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Belge no veya düzeltme nedeni"
            rows={3}
            value={note}
          />
        </label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <footer className="modal__actions">
          <button className="button button--secondary" onClick={onClose} type="button">
            Vazgeç
          </button>
          <button className="button button--primary" disabled={saving} type="submit">
            {saving ? "Kaydediliyor…" : "Hareketi kaydet"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
