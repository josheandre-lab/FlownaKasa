import { useState, type FormEvent } from "react";
import type { CreateProductInput, Product, ProductUnit } from "../../domain/types";
import { parseCurrencyToCents, parseQuantityToMilli } from "../../lib/formatters";
import { backend } from "../../services/backend";
import { Modal } from "../../components/Modal";

interface ProductDialogProps {
  initialBarcode?: string;
  onClose: () => void;
  onCreated: (product: Product) => void;
}

interface ProductFormState {
  barcode: string;
  name: string;
  category: string;
  brand: string;
  unit: ProductUnit;
  purchasePrice: string;
  salePrice: string;
  vatRate: string;
  openingStock: string;
  criticalStock: string;
}

export function ProductDialog({
  initialBarcode = "",
  onClose,
  onCreated,
}: ProductDialogProps) {
  const [form, setForm] = useState<ProductFormState>(() => ({
    barcode: initialBarcode,
    name: "",
    category: "",
    brand: "",
    unit: "PIECE",
    purchasePrice: "0,00",
    salePrice: "0,00",
    vatRate: "10",
    openingStock: "0",
    criticalStock: "5",
  }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function update<K extends keyof ProductFormState>(
    key: K,
    value: ProductFormState[K],
  ) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      const vatPercent = Number(form.vatRate);
      if (!Number.isInteger(vatPercent) || vatPercent < 0 || vatPercent > 100) {
        throw new Error("KDV oranı 0 ile 100 arasında tam sayı olmalı.");
      }

      const input: CreateProductInput = {
        barcode: form.barcode.trim(),
        name: form.name.trim(),
        category: form.category.trim(),
        brand: form.brand.trim(),
        unit: form.unit,
        purchasePriceCents: parseCurrencyToCents(form.purchasePrice),
        salePriceCents: parseCurrencyToCents(form.salePrice),
        vatBps: vatPercent * 100,
        initialStockQtyMilli: parseQuantityToMilli(form.openingStock),
        criticalStockQtyMilli: parseQuantityToMilli(form.criticalStock),
      };

      if (!input.barcode || !input.name) {
        throw new Error("Barkod ve ürün adı zorunludur.");
      }

      setSaving(true);
      const product = await backend.createProduct(input);
      onCreated(product);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Ürün kaydedilemedi.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      description="Barkod metin olarak saklanır; baştaki sıfırlar korunur."
      onClose={onClose}
      title={initialBarcode ? "Tanımsız barkodu kaydet" : "Yeni ürün"}
      width="large"
    >
      <form className="form" onSubmit={submit}>
        <div className="form-grid form-grid--two">
          <label className="field">
            <span>Barkod *</span>
            <input
              autoFocus
              maxLength={128}
              onChange={(event) => update("barcode", event.target.value)}
              placeholder="869..."
              required
              value={form.barcode}
            />
          </label>
          <label className="field">
            <span>Ürün adı *</span>
            <input
              maxLength={160}
              onChange={(event) => update("name", event.target.value)}
              placeholder="Ürünün tam adı"
              required
              value={form.name}
            />
          </label>
          <label className="field">
            <span>Kategori</span>
            <input
              maxLength={80}
              onChange={(event) => update("category", event.target.value)}
              placeholder="Örn. İçecek"
              value={form.category}
            />
          </label>
          <label className="field">
            <span>Marka</span>
            <input
              maxLength={80}
              onChange={(event) => update("brand", event.target.value)}
              placeholder="İsteğe bağlı"
              value={form.brand}
            />
          </label>
          <label className="field">
            <span>Birim</span>
            <select
              onChange={(event) =>
                update("unit", event.target.value as ProductUnit)
              }
              value={form.unit}
            >
              <option value="PIECE">Adet</option>
              <option value="KG">Kilogram</option>
              <option value="LITER">Litre</option>
              <option value="PACK">Paket</option>
            </select>
          </label>
          <label className="field">
            <span>KDV oranı (%)</span>
            <select
              onChange={(event) => update("vatRate", event.target.value)}
              value={form.vatRate}
            >
              <option value="0">0</option>
              <option value="1">1</option>
              <option value="10">10</option>
              <option value="20">20</option>
            </select>
          </label>
          <label className="field">
            <span>Alış fiyatı (TL)</span>
            <input
              inputMode="decimal"
              onChange={(event) => update("purchasePrice", event.target.value)}
              value={form.purchasePrice}
            />
          </label>
          <label className="field">
            <span>Satış fiyatı (TL)</span>
            <input
              inputMode="decimal"
              onChange={(event) => update("salePrice", event.target.value)}
              value={form.salePrice}
            />
          </label>
          <label className="field">
            <span>Açılış stoğu</span>
            <input
              inputMode="decimal"
              onChange={(event) => update("openingStock", event.target.value)}
              value={form.openingStock}
            />
          </label>
          <label className="field">
            <span>Kritik stok seviyesi</span>
            <input
              inputMode="decimal"
              onChange={(event) => update("criticalStock", event.target.value)}
              value={form.criticalStock}
            />
          </label>
        </div>

        {error ? <p className="form-error" role="alert">{error}</p> : null}

        <footer className="modal__actions">
          <button className="button button--secondary" onClick={onClose} type="button">
            Vazgeç
          </button>
          <button className="button button--primary" disabled={saving} type="submit">
            {saving ? "Kaydediliyor…" : "Ürünü kaydet"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
