import { Icon } from "../../components/Icon";
import type { BackendMode } from "../../domain/types";

interface SettingsPageProps {
  backendMode: BackendMode;
}

export function SettingsPage({ backendMode }: SettingsPageProps) {
  return (
    <section className="page">
      <header className="page-header">
        <div>
          <h1>Ayarlar ve sistem durumu</h1>
          <p>İlk aşamada hazırlanan yerel çalışma sınırları.</p>
        </div>
      </header>

      <div className="settings-list">
        <article>
          <span className="settings-list__icon"><Icon name="database" /></span>
          <div><h2>Yerel veritabanı</h2><p>Tauri masaüstünde SQLite dosyası kullanıcıya özel LocalAppData klasöründe tutulur.</p></div>
          <span className={backendMode === "desktop" ? "status status--ok" : "status status--warning"}>
            {backendMode === "desktop" ? "Bağlı" : "Tarayıcı önizlemesi"}
          </span>
        </article>
        <article>
          <span className="settings-list__icon"><Icon name="printer" /></span>
          <div><h2>Etiket yazdırma</h2><p>EAN-13 üretimi ve sistem yazdırma penceresi hazır; yazıcıya özel sessiz baskı ikinci aşamadır.</p></div>
          <span className="status">Hazır / sınırlı</span>
        </article>
        <article>
          <span className="settings-list__icon"><Icon name="cash" /></span>
          <div><h2>Ödeme kaydı</h2><p>Nakit ve kart satış türü kaydedilir. Fiziksel POS cihazı veya banka entegrasyonu yoktur.</p></div>
          <span className="status status--ok">Yerel</span>
        </article>
        <article>
          <span className="settings-list__icon"><Icon name="stock" /></span>
          <div><h2>Yedekleme</h2><p>SQLite Backup API ile tutarlı yedek alma servisi bir sonraki küçük geliştirme adımıdır.</p></div>
          <span className="status status--warning">Sıradaki adım</span>
        </article>
      </div>
    </section>
  );
}
