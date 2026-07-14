import { useEffect, useState, type ReactNode } from "react";
import type { AppPage, BackendMode } from "../domain/types";
import {
  APP_NAME,
  APP_VERSION,
  CONTACT_PHONE_DISPLAY,
  CONTACT_PHONE_URI,
  DEVELOPER_NAME,
} from "../config/appInfo";
import { Icon, type IconName } from "./Icon";

interface AppShellProps {
  backendMode: BackendMode;
  children: ReactNode;
  currentPage: AppPage;
  onNavigate: (page: AppPage) => void;
}

const navigation: Array<{
  id: AppPage;
  label: string;
  icon: IconName;
}> = [
  { id: "sales", label: "Satış", icon: "cart" },
  { id: "saleHistory", label: "Satış Geçmişi", icon: "history" },
  { id: "products", label: "Ürün & Stok", icon: "box" },
  { id: "labels", label: "Etiketler", icon: "tag" },
  { id: "reports", label: "Raporlar", icon: "chart" },
  { id: "settings", label: "Ayarlar", icon: "settings" },
];

function formatClock(date: Date): string {
  return new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function AppShell({
  backendMode,
  children,
  currentPage,
  onNavigate,
}: AppShellProps) {
  const [now, setNow] = useState(() => new Date());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    function closeContactOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setContactOpen(false);
      }
    }
    window.addEventListener("keydown", closeContactOnEscape);
    return () => window.removeEventListener("keydown", closeContactOnEscape);
  }, []);

  function navigate(page: AppPage) {
    onNavigate(page);
    setMobileMenuOpen(false);
  }

  return (
    <div className="app-shell">
      <aside className={mobileMenuOpen ? "sidebar sidebar--open" : "sidebar"}>
        <div className="brand">
          <img alt="" className="brand__mark" src="/flownakasa-logo.png" />
          <span>{APP_NAME}</span>
        </div>
        <nav aria-label="Ana menü" className="sidebar__nav">
          {navigation.map((item) => (
            <button
              aria-current={currentPage === item.id ? "page" : undefined}
              className={
                currentPage === item.id
                  ? "nav-item nav-item--active"
                  : "nav-item"
              }
              key={item.id}
              onClick={() => navigate(item.id)}
              type="button"
            >
              <Icon name={item.icon} size={22} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar__footer">
          <div className="sidebar__runtime">
            <Icon name="database" size={17} />
            <span>{backendMode === "desktop" ? "Yerel SQLite • Çevrimdışı" : "Önizleme modu"}</span>
          </div>
          <div className="sidebar__credit">
            <strong>Developed By {DEVELOPER_NAME}</strong>
            <span>{APP_NAME} v{APP_VERSION}</span>
          </div>
          <div className="sidebar__contact-wrap">
            {contactOpen ? (
              <div className="sidebar__contact-popover" id="contact-popover" role="dialog">
                <button
                  aria-label="İletişim penceresini kapat"
                  onClick={() => setContactOpen(false)}
                  type="button"
                >
                  ×
                </button>
                <span>Geliştirici</span>
                <strong>{DEVELOPER_NAME}</strong>
                <a href={`tel:${CONTACT_PHONE_URI}`}>
                  <Icon name="phone" size={15} />
                  {CONTACT_PHONE_DISPLAY}
                </a>
              </div>
            ) : null}
            <button
              aria-controls="contact-popover"
              aria-expanded={contactOpen}
              className="sidebar__contact-button"
              onClick={() => setContactOpen((open) => !open)}
              type="button"
            >
              <Icon name="phone" size={15} />
              İletişim
            </button>
          </div>
        </div>
      </aside>

      {mobileMenuOpen ? (
        <button
          aria-label="Menüyü kapat"
          className="sidebar-backdrop"
          onClick={() => setMobileMenuOpen(false)}
          type="button"
        />
      ) : null}

      <section className="app-workspace">
        <header className="topbar">
          <div className="topbar__left">
            <button
              aria-label="Menüyü aç"
              className="icon-button mobile-menu-button"
              onClick={() => setMobileMenuOpen(true)}
              type="button"
            >
              <Icon name="menu" />
            </button>
            <strong>Kasa 1</strong>
            <span className="status-dot" />
            <span>Çevrimdışı hazır</span>
          </div>
          <div className="topbar__right">
            <time dateTime={now.toISOString()}>{formatClock(now)}</time>
          </div>
        </header>
        <main className="app-content">{children}</main>
      </section>
    </div>
  );
}
