import { useDeferredValue, useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import type { Product } from "../../domain/types";
import {
  formatCurrency,
  formatQuantity,
  multiplyCentsByMilli,
  unitLabel,
} from "../../lib/formatters";

interface ProductsPageProps {
  onAddProduct: () => void;
  onBulkMovement: () => void;
  onEditPrice: (product: Product) => void;
  onEditStock: (product: Product) => void;
  products: Product[];
}

export function ProductsPage({
  onAddProduct,
  onBulkMovement,
  onEditPrice,
  onEditStock,
  products,
}: ProductsPageProps) {
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"products" | "stock">("products");
  const [criticalOnly, setCriticalOnly] = useState(false);
  const deferredQuery = useDeferredValue(query.trim().toLocaleLowerCase("tr-TR"));

  const filteredProducts = useMemo(() => {
    if (!deferredQuery) {
      return products;
    }
    return products.filter((product) =>
      [product.name, product.barcode, product.category, product.brand]
        .join(" ")
        .toLocaleLowerCase("tr-TR")
        .includes(deferredQuery),
    );
  }, [deferredQuery, products]);

  const visibleProducts = useMemo(
    () =>
      activeTab === "stock" && criticalOnly
        ? filteredProducts.filter(
            (product) =>
              product.stockQtyMilli <= product.criticalStockQtyMilli,
          )
        : filteredProducts,
    [activeTab, criticalOnly, filteredProducts],
  );

  const criticalCount = products.filter(
    (product) => product.stockQtyMilli <= product.criticalStockQtyMilli,
  ).length;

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

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Ürün & Stok</h1>
          <p>Ürün kartları, fiyatlar ve stok hareketleri tek çalışma alanında.</p>
        </div>
        <div className="page-actions">
          <button className="button button--secondary" onClick={onBulkMovement} type="button">
            <Icon name="stock" size={18} />
            Toplu stok girişi
          </button>
          <button className="button button--primary" onClick={onAddProduct} type="button">
            <Icon name="plus" size={19} />
            Yeni ürün
          </button>
        </div>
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
          <strong>{products.length > 0 ? formatCurrency(stockValue) : "Ürün yok"}</strong>
        </div>
      </div>

      <div className="section-tabs" role="tablist" aria-label="Ürün ve stok görünümü">
        <button
          aria-selected={activeTab === "products"}
          className={activeTab === "products" ? "section-tab section-tab--active" : "section-tab"}
          onClick={() => setActiveTab("products")}
          role="tab"
          type="button"
        >
          <Icon name="box" size={18} />
          Ürün listesi
        </button>
        <button
          aria-selected={activeTab === "stock"}
          className={activeTab === "stock" ? "section-tab section-tab--active" : "section-tab"}
          onClick={() => setActiveTab("stock")}
          role="tab"
          type="button"
        >
          <Icon name="stock" size={18} />
          Stok hareketleri
        </button>
      </div>

      <div className="toolbar">
        <label className="search-field search-field--compact">
          <Icon name="search" />
          <input
            aria-label="Ürünlerde ara"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ad, barkod, kategori veya marka ara"
            value={query}
          />
        </label>
        {activeTab === "stock" ? (
          <label className="check-control">
            <input
              checked={criticalOnly}
              onChange={(event) => setCriticalOnly(event.target.checked)}
              type="checkbox"
            />
            Yalnız kritik stok
          </label>
        ) : null}
        <span className="toolbar__count">{visibleProducts.length} ürün</span>
      </div>

      <div className="table-panel">
        {activeTab === "products" ? (
          <div className="data-table data-table--products" role="table" aria-label="Ürün listesi">
            <div className="data-table__header" role="row">
              <span role="columnheader">Ürün</span>
              <span role="columnheader">Barkod</span>
              <span role="columnheader">Satış fiyatı</span>
              <span role="columnheader">Stok</span>
              <span role="columnheader">Durum</span>
            </div>
            {visibleProducts.map((product) => {
              const critical =
                product.stockQtyMilli <= product.criticalStockQtyMilli;
              return (
                <div className="data-table__row" key={product.uid} role="row">
                  <span className="product-cell" role="cell">
                    <strong>{product.name}</strong>
                    <small>
                      {[product.brand, product.category, unitLabel(product.unit)]
                        .filter(Boolean)
                        .join(" • ")}
                    </small>
                  </span>
                  <code role="cell">{product.barcode}</code>
                  <button className="inline-edit-button number-cell" onClick={() => onEditPrice(product)} role="cell" type="button" title="Satış fiyatını değiştir">
                    {formatCurrency(product.salePriceCents)}
                  </button>
                  <button className="inline-edit-button number-cell" onClick={() => onEditStock(product)} role="cell" type="button" title="Stok hareketi ekle">
                    {formatQuantity(product.stockQtyMilli)}
                  </button>
                  <span role="cell">
                    <span className={critical ? "status status--warning" : "status status--ok"}>
                      {critical ? "Kritik stok" : "Normal"}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="data-table data-table--stock" role="table" aria-label="Stok listesi">
            <div className="data-table__header" role="row">
              <span role="columnheader">Ürün</span>
              <span role="columnheader">Mevcut</span>
              <span role="columnheader">Kritik seviye</span>
              <span role="columnheader">Değer</span>
              <span role="columnheader"><span className="sr-only">İşlem</span></span>
            </div>
            {visibleProducts.map((product) => {
              const critical =
                product.stockQtyMilli <= product.criticalStockQtyMilli;
              return (
                <div className="data-table__row" key={product.uid} role="row">
                  <span className="product-cell" role="cell">
                    <strong>{product.name}</strong>
                    <small>{product.barcode}</small>
                  </span>
                  <button className={critical ? "inline-edit-button number-cell text-warning" : "inline-edit-button number-cell"} onClick={() => onEditStock(product)} role="cell" type="button" title="Stok hareketi ekle">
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
                      onClick={() => onEditStock(product)}
                      type="button"
                    >
                      Hareket ekle
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {visibleProducts.length === 0 ? (
          <div className="empty-state">
            <Icon name="box" size={30} />
            <strong>Ürün bulunamadı</strong>
            <span>Aramayı değiştirin veya yeni bir ürün ekleyin.</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}
