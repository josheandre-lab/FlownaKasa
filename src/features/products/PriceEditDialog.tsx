import { useState, type FormEvent } from "react";
import { Modal } from "../../components/Modal";
import type { Product } from "../../domain/types";
import { centsToInput, parseCurrencyToCents } from "../../lib/formatters";
import { backend } from "../../services/backend";

interface PriceEditDialogProps { product: Product; onClose: () => void; onSaved: (product: Product) => void; }

export function PriceEditDialog({ product, onClose, onSaved }: PriceEditDialogProps) {
  const [price, setPrice] = useState(() => centsToInput(product.salePriceCents));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setSaving(true);
    try { onSaved(await backend.updateProductPrice({ productUid: product.uid, salePriceCents: parseCurrencyToCents(price) })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Fiyat güncellenemedi."); }
    finally { setSaving(false); }
  }
  return <Modal description={`${product.name} • ${product.barcode}`} onClose={onClose} title="Satış fiyatını değiştir" width="small"><form className="form" onSubmit={submit}><label className="field"><span>Yeni satış fiyatı (TL)</span><input autoFocus inputMode="decimal" onChange={(event) => setPrice(event.target.value)} value={price} /></label>{error ? <p className="form-error" role="alert">{error}</p> : null}<footer className="modal__actions"><button className="button button--secondary" onClick={onClose} type="button">Vazgeç</button><button className="button button--primary" disabled={saving} type="submit">{saving ? "Kaydediliyor…" : "Fiyatı kaydet"}</button></footer></form></Modal>;
}
