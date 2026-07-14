import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import type { SaleHistoryEntry } from "../../domain/types";
import { formatCurrency, formatDateTime, formatQuantity, unitLabel } from "../../lib/formatters";
import { backend } from "../../services/backend";

function paymentLabel(sale: SaleHistoryEntry): string {
  return sale.payments
    .map((payment) => payment.method === "CASH" ? "Nakit" : "Kart")
    .join(" + ");
}

export function SaleHistoryPage() {
  const [sales, setSales] = useState<SaleHistoryEntry[]>([]);
  const [query, setQuery] = useState("");
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    backend.listSales()
      .then((result) => { if (active) setSales(result); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Satış geçmişi yüklenemedi."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const filteredSales = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("tr-TR");
    if (!normalized) return sales;
    return sales.filter((sale) =>
      sale.saleNo.toLocaleLowerCase("tr-TR").includes(normalized)
      || sale.items.some((item) => item.productName.toLocaleLowerCase("tr-TR").includes(normalized)),
    );
  }, [query, sales]);

  const selectedSale = sales.find((sale) => sale.saleUid === selectedUid) ?? null;

  return (
    <section className="page">
      <header className="page-header"><div><h1>Satış geçmişi</h1><p>Tamamlanan satışları ve ödeme ayrıntılarını inceleyin.</p></div></header>
      <div className="toolbar">
        <label className="search-field search-field--compact"><Icon name="search" size={18} /><input aria-label="Satışlarda ara" onChange={(event) => setQuery(event.target.value)} placeholder="Fiş no veya ürün ara" value={query} /></label>
        <span className="toolbar__count">{filteredSales.length} satış</span>
      </div>
      {error ? <div className="empty-state"><Icon name="alert" size={28} /><strong>Satışlar yüklenemedi</strong><span>{error}</span></div> : null}
      {!error && loading ? <div className="empty-state"><strong>Satışlar yükleniyor…</strong></div> : null}
      {!error && !loading && filteredSales.length === 0 ? <div className="empty-state"><Icon name="history" size={30} /><strong>{sales.length ? "Aramanızla eşleşen satış yok" : "Henüz tamamlanan satış yok"}</strong><span>Yeni bir satış tamamlandığında burada görünecek.</span></div> : null}
      {!error && !loading && filteredSales.length > 0 ? (
        <div className="table-panel"><div className="data-table data-table--sales-history">
          <div className="data-table__header"><span>Fiş no</span><span>Tarih</span><span>Ödeme</span><span>Ürün</span><span>Toplam</span></div>
          {filteredSales.map((sale) => <button className="data-table__row sale-history-row" key={sale.saleUid} onClick={() => setSelectedUid(sale.saleUid)} type="button"><code>{sale.saleNo}</code><span>{formatDateTime(sale.completedAtMs)}</span><span><span className="status">{paymentLabel(sale)}</span></span><span>{sale.items.length} kalem</span><strong>{formatCurrency(sale.totalCents)}</strong></button>)}
        </div></div>
      ) : null}
      {selectedSale ? (
        <div className="sale-detail-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedUid(null); }}>
          <section aria-label="Satış ayrıntısı" className="sale-detail-panel">
            <header><div><span>Satış ayrıntısı</span><h2>{selectedSale.saleNo}</h2><small>{formatDateTime(selectedSale.completedAtMs)}</small></div><button aria-label="Satış ayrıntısını kapat" className="icon-button" onClick={() => setSelectedUid(null)} type="button">×</button></header>
            <div className="sale-detail-items">{selectedSale.items.map((item, index) => <div key={`${item.barcode}-${index}`}><span><strong>{item.productName}</strong><small>{item.barcode}</small></span><span><small>{formatQuantity(item.quantityMilli)} {unitLabel(item.unit)} × {formatCurrency(item.unitPriceCents)}</small><strong>{formatCurrency(item.totalCents)}</strong></span></div>)}</div>
            <footer><span><small>Ödeme</small><strong>{paymentLabel(selectedSale)}</strong></span><span><small>Genel toplam</small><strong>{formatCurrency(selectedSale.totalCents)}</strong></span></footer>
          </section>
        </div>
      ) : null}
    </section>
  );
}
