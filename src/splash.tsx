import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { APP_NAME, APP_VERSION, DEVELOPER_NAME } from "./config/appInfo";
import "./splash.css";

const stages = [
  { afterMs: 0, progress: 10, text: "Başlatılıyor…" },
  { afterMs: 850, progress: 34, text: "Yerel veritabanı hazırlanıyor…" },
  { afterMs: 1_750, progress: 58, text: "Ürün ve stok kayıtları denetleniyor…" },
  { afterMs: 2_700, progress: 80, text: "Güncellemeler denetleniyor…" },
  { afterMs: 3_500, progress: 94, text: "Kasa arayüzü hazırlanıyor…" },
] as const;

const stepLabels = ["Veritabanı", "Stok", "Güncelleme", "Arayüz"];

function activeStep(progress: number): number {
  if (progress >= 88) return 3;
  if (progress >= 66) return 2;
  if (progress >= 42) return 1;
  return 0;
}

function DotCluster({ position }: { position: "top" | "bottom" }) {
  const rows = position === "top" ? [6, 6, 5, 5, 4, 3, 2] : [1, 2, 3, 4, 4, 5];
  return <div aria-hidden="true" className={`splash-dots splash-dots--${position}`}>{rows.map((count, rowIndex) => <div key={rowIndex} style={{ marginLeft: rowIndex * 12 }}>{Array.from({ length: count }, (_, dotIndex) => <span key={dotIndex} style={{ animationDelay: `${(rowIndex + dotIndex) * 0.12}s`, height: Math.max(8, 16 - rowIndex - (dotIndex % 2)), width: Math.max(8, 16 - rowIndex - (dotIndex % 2)) }} />)}</div>)}</div>;
}

function Splash() {
  const [stageIndex, setStageIndex] = useState(0);

  useEffect(() => {
    const timers = stages.slice(1).map((stage, index) => window.setTimeout(() => setStageIndex(index + 1), stage.afterMs));
    return () => timers.forEach(window.clearTimeout);
  }, []);

  const stage = stages[stageIndex];
  const currentStep = activeStep(stage.progress);

  return (
    <main className="splash-frame">
      <DotCluster position="top" />
      <DotCluster position="bottom" />
      <section className="splash-brand">
        <img alt="" src="/flownakasa-logo.png" />
        <h1>{APP_NAME}</h1>
        <p>BARKODLU SATIŞ &amp; STOK YÖNETİMİ</p>
      </section>
      <section aria-label="Uygulama başlatılıyor" className="splash-status">
        <header><span>YÜKLENİYOR</span><small>Version {APP_VERSION}</small></header>
        <strong key={stage.text}>{stage.text}</strong>
        <div aria-hidden="true" className="splash-progress"><span style={{ width: `${stage.progress}%` }} /></div>
        <div className="splash-steps">{stepLabels.map((label, index) => <div className={index <= currentStep ? "splash-step splash-step--active" : "splash-step"} key={label}><span />{label}</div>)}</div>
        <footer>Developed by {DEVELOPER_NAME}</footer>
      </section>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById("splash-root") as HTMLElement).render(<React.StrictMode><Splash /></React.StrictMode>);
