import { Icon } from "../../components/Icon";
import type { DashboardSummary, Product } from "../../domain/types";
import { formatCurrency, formatQuantity } from "../../lib/formatters";

interface ReportsPageProps {
  products: Product[];
  summary: DashboardSummary;
}

export function ReportsPage({ products, summary }: ReportsPageProps) {
  const criticalProducts = products
    .filter((product) => product.stockQtyMilli <= product.criticalStockQtyMilli)
    .slice(0, 6);

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Rapor özeti</h1>
          <p>Yerel veritabanındaki bugünkü satış ve stok görünümü.</p>
        </div>
      </header>

      <div className="report-metrics">
        <div><span>Bugünkü satış</span><strong>{formatCurrency(summary.todaySalesCents)}</strong><small>{summary.todaySalesCount} işlem</small></div>
        <div><span>Aktif ürün</span><strong>{summary.activeProductCount}</strong><small>satışa açık ürün</small></div>
        <div><span>Kritik stok</span><strong>{summary.criticalProductCount}</strong><small>yenilenmesi gereken</small></div>
        <div><span>Stok değeri</span><strong>{formatCurrency(summary.totalStockValueCents)}</strong><small>alış maliyetiyle</small></div>
      </div>

      <section className="report-section">
        <header>
          <div>
            <h2>Kritik stok listesi</h2>
            <p>Mevcut stok kritik seviyeye eşit veya altındadır.</p>
          </div>
        </header>
        {criticalProducts.length ? (
          <div className="critical-list">
            {criticalProducts.map((product) => (
              <div key={product.uid}>
                <span className="critical-list__icon"><Icon name="alert" size={19} /></span>
                <span><strong>{product.name}</strong><small>{product.barcode}</small></span>
                <span><small>Mevcut / kritik</small><strong>{formatQuantity(product.stockQtyMilli)} / {formatQuantity(product.criticalStockQtyMilli)}</strong></span>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state"><Icon name="check" size={30} /><strong>Kritik stok yok</strong></div>
        )}
      </section>
    </section>
  );
}
