import { useDeferredValue, useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import type { Product } from "../../domain/types";
import { formatCurrency } from "../../lib/formatters";
import { Ean13Barcode, normalizeEan13 } from "./Ean13Barcode";

interface LabelsPageProps {
  products: Product[];
}

type LabelSize = "40x30" | "50x30" | "100x50";

export function LabelsPage({ products }: LabelsPageProps) {
  const [selectedUid, setSelectedUid] = useState(products[0]?.uid ?? "");
  const [quantity, setQuantity] = useState(1);
  const [size, setSize] = useState<LabelSize>("50x30");
  const [productQuery, setProductQuery] = useState("");
  const deferredQuery = useDeferredValue(productQuery.trim().toLocaleLowerCase("tr-TR"));
  const filteredProducts = useMemo(() => products.filter((product) => !deferredQuery || `${product.name} ${product.barcode}`.toLocaleLowerCase("tr-TR").includes(deferredQuery)), [deferredQuery, products]);

  const selectedProduct =
    products.find((product) => product.uid === selectedUid) ?? products[0];
  const normalizedBarcode = selectedProduct
    ? normalizeEan13(selectedProduct.barcode)
    : null;
  const labels = useMemo(
    () => Array.from({ length: Math.max(1, Math.min(100, quantity)) }),
    [quantity],
  );

  return (
    <section className="page labels-page">
      <header className="page-header">
        <div>
          <h1>Barkod etiketleri</h1>
          <p>EAN-13 etiketi oluşturun ve Windows sistem yazdırma penceresine gönderin.</p>
        </div>
        <button
          className="button button--primary print-action"
          disabled={!selectedProduct || !normalizedBarcode}
          onClick={() => window.print()}
          type="button"
        >
          <Icon name="printer" size={20} />
          Yazdırma penceresini aç
        </button>
      </header>

      <div className="label-workspace">
        <aside className="label-controls">
          <label className="field"><span>Ürün ara</span><input onChange={(event) => setProductQuery(event.target.value)} placeholder="Ad veya barkod" value={productQuery} /></label>
          <label className="field">
            <span>Ürün</span>
            <select
              onChange={(event) => setSelectedUid(event.target.value)}
              value={selectedProduct?.uid ?? ""}
            >
              {filteredProducts.map((product) => (
                <option key={product.uid} value={product.uid}>
                  {product.name} — {product.barcode}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Etiket ölçüsü</span>
            <select
              onChange={(event) => setSize(event.target.value as LabelSize)}
              value={size}
            >
              <option value="40x30">40 × 30 mm</option>
              <option value="50x30">50 × 30 mm</option>
              <option value="100x50">100 × 50 mm</option>
            </select>
          </label>
          <label className="field">
            <span>Adet</span>
            <input
              max={100}
              min={1}
              onChange={(event) =>
                setQuantity(Math.max(1, Math.min(100, Number(event.target.value) || 1)))
              }
              type="number"
              value={quantity}
            />
          </label>
          <div className="info-callout">
            <Icon name="alert" size={19} />
            <p>
              Bu ilk sürüm geçerli EAN-13 üretir ve sistem yazdırma penceresini açar.
              Sessiz termal baskı; yazıcı modeli, DPI ve sürücü belli olduğunda eklenir.
            </p>
          </div>
          {selectedProduct && !normalizedBarcode ? (
            <p className="form-error" role="alert">
              Seçili barkod geçerli bir EAN-13 değil. Bu ürün için etiket baskısı engellendi.
            </p>
          ) : null}
        </aside>

        <div className="label-preview-area">
          <div className="label-preview-toolbar">
            <strong>Baskı ön izlemesi</strong>
            <span>{quantity} etiket • {size.replace("x", " × ")} mm</span>
          </div>
          <div className={`label-sheet label-sheet--${size}`}>
            {selectedProduct
              ? labels.map((_, index) => (
                  <article className={`product-label product-label--${size}`} key={index}>
                    <header><img alt="" src="/flownakasa-logo.png" /><strong>{selectedProduct.name}</strong></header>
                    <Ean13Barcode value={selectedProduct.barcode} />
                    <footer><strong>{formatCurrency(selectedProduct.salePriceCents)}</strong><small>Günc. {new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "2-digit" }).format(selectedProduct.updatedAtMs)}</small></footer>
                  </article>
                ))
              : null}
          </div>
        </div>
      </div>
    </section>
  );
}
