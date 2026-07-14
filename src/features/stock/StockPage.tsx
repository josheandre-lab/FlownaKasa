import { useDeferredValue, useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import type { Product } from "../../domain/types";
import { formatCurrency, formatQuantity, multiplyCentsByMilli } from "../../lib/formatters";

interface StockPageProps {
  onAddMovement: (product: Product) => void;
  onBulkMovement: () => void;
  products: Product[];
}

export function StockPage({ onAddMovement, onBulkMovement, products }: StockPageProps) {
  const [query, setQuery] = useState("");
  const [criticalOnly, setCriticalOnly] = useState(false);
  const deferredQuery = useDeferredValue(query.trim().toLocaleLowerCase("tr-TR"));

  const filteredProducts = useMemo(
    () =>
      products.filter((product) => {
        const isCritical =
          product.stockQtyMilli <= product.criticalStockQtyMilli;
        const matchesQuery =
          !deferredQuery ||
          `${product.name} ${product.barcode}`
            .toLocaleLowerCase("tr-TR")
            .includes(deferredQuery);
        return matchesQuery && (!criticalOnly || isCritical);
      }),
    [criticalOnly, deferredQuery, products],
  );

  const stockValue = useMemo(
    () =>
      products.reduce(
        (sum, product) =>
          sum +
          multiplyCentsByMilli(
            product.purchasePriceCents,
            product.stockQtyMilli,
          ),
        0,
      ),
    [products],
  );

  const criticalCount = products.filter(
    (product) => product.stockQtyMilli <= product.criticalStockQtyMilli,
  ).length;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Stok takibi</h1>
          <p>Stok değişiklikleri doğrudan yazılmaz; her işlem hareket kaydı oluşturur.</p>
        </div>
        <button className="button button--primary" onClick={onBulkMovement} type="button"><Icon name="plus" size={19} />Toplu stok girişi</button>
      </header>

      <div className="summary-strip">
        <div>
          <span>Aktif ürün</span>
          <strong>{products.length}</strong>
        </div>
        <div className={criticalCount > 0 ? "summary-strip__warning" : undefined}>
          <span>Kritik stok</span>
          <strong>{criticalCount}</strong>
        </div>
        <div>
          <span>Alış maliyetiyle stok değeri</span>
          <strong>{formatCurrency(stockValue)}</strong>
        </div>
      </div>

      <div className="toolbar">
        <label className="search-field search-field--compact">
          <Icon name="search" />
          <input
            aria-label="Stokta ara"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ürün veya barkod ara"
            value={query}
          />
        </label>
        <label className="check-control">
          <input
            checked={criticalOnly}
            onChange={(event) => setCriticalOnly(event.target.checked)}
            type="checkbox"
          />
          Yalnız kritik stok
        </label>
      </div>

      <div className="table-panel">
        <div className="data-table data-table--stock" role="table" aria-label="Stok listesi">
          <div className="data-table__header" role="row">
            <span role="columnheader">Ürün</span>
            <span role="columnheader">Mevcut</span>
            <span role="columnheader">Kritik seviye</span>
            <span role="columnheader">Değer</span>
            <span role="columnheader"><span className="sr-only">İşlem</span></span>
          </div>
          {filteredProducts.map((product) => {
            const critical =
              product.stockQtyMilli <= product.criticalStockQtyMilli;
            return (
              <div className="data-table__row" key={product.uid} role="row">
                <span className="product-cell" role="cell">
                  <strong>{product.name}</strong>
                  <small>{product.barcode}</small>
                </span>
                <button className={critical ? "inline-edit-button number-cell text-warning" : "inline-edit-button number-cell"} onClick={() => onAddMovement(product)} role="cell" type="button" title="Stok hareketi ekle">
                  {formatQuantity(product.stockQtyMilli)}
                </button>
                <span className="number-cell" role="cell">
                  {formatQuantity(product.criticalStockQtyMilli)}
                </span>
                <span className="number-cell" role="cell">
                  {formatCurrency(
                    multiplyCentsByMilli(
                      product.purchasePriceCents,
                      product.stockQtyMilli,
                    ),
                  )}
                </span>
                <span className="row-action" role="cell">
                  <button
                    className="button button--secondary button--small"
                    onClick={() => onAddMovement(product)}
                    type="button"
                  >
                    Hareket ekle
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
