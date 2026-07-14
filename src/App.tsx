import { useCallback, useEffect, useState } from "react";
import "./App.css";
import { AppShell } from "./components/AppShell";
import { Toast } from "./components/Toast";
import type {
  AppPage,
  DashboardSummary,
  Product,
} from "./domain/types";
import { LabelsPage } from "./features/labels/LabelsPage";
import { ProductDialog } from "./features/products/ProductDialog";
import { PriceEditDialog } from "./features/products/PriceEditDialog";
import { ProductsPage } from "./features/products/ProductsPage";
import { ReportsPage } from "./features/reports/ReportsPage";
import { SalesPage } from "./features/sales/SalesPage";
import { SaleHistoryPage } from "./features/sales/SaleHistoryPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { StockMovementDialog } from "./features/stock/StockMovementDialog";
import { BulkStockDialog } from "./features/stock/BulkStockDialog";
import { backend, getBackendMode } from "./services/backend";

const emptySummary: DashboardSummary = {
  activeProductCount: 0,
  criticalProductCount: 0,
  totalStockValueCents: 0,
  todaySalesCents: 0,
  todaySalesCount: 0,
};

interface ProductDialogState {
  addToSale: boolean;
  barcode: string;
}

interface ToastState {
  kind: "success" | "error";
  message: string;
}

function App() {
  const backendMode = getBackendMode();
  const [currentPage, setCurrentPage] = useState<AppPage>("sales");
  const [products, setProducts] = useState<Product[]>([]);
  const [summary, setSummary] = useState<DashboardSummary>(emptySummary);
  const [loading, setLoading] = useState(true);
  const [startupError, setStartupError] = useState("");
  const [productDialog, setProductDialog] =
    useState<ProductDialogState | null>(null);
  const [stockProduct, setStockProduct] = useState<Product | null>(null);
  const [priceProduct, setPriceProduct] = useState<Product | null>(null);
  const [bulkStockOpen, setBulkStockOpen] = useState(false);
  const [pendingSaleProduct, setPendingSaleProduct] =
    useState<Product | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const refreshData = useCallback(async () => {
    const [nextProducts, nextSummary] = await Promise.all([
      backend.listProducts(),
      backend.getDashboardSummary(),
    ]);
    setProducts(nextProducts);
    setSummary(nextSummary);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        await refreshData();
      } catch (error) {
        if (active) {
          setStartupError(
            error instanceof Error
              ? error.message
              : "Yerel veritabanı başlatılamadı.",
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [refreshData]);

  const dismissToast = useCallback(() => setToast(null), []);
  const consumePendingProduct = useCallback(
    () => setPendingSaleProduct(null),
    [],
  );

  async function handleProductCreated(product: Product) {
    const shouldAddToSale = productDialog?.addToSale ?? false;
    setProductDialog(null);
    setProducts((current) => [
      product,
      ...current.filter((item) => item.uid !== product.uid),
    ]);
    if (shouldAddToSale) {
      setPendingSaleProduct(product);
      setCurrentPage("sales");
    }
    setToast({ kind: "success", message: `${product.name} kaydedildi.` });
    try {
      setSummary(await backend.getDashboardSummary());
    } catch {
      // Ürün başarıyla kaydedildi; özet yenileme hatası ana işlemi geri almaz.
    }
  }

  async function handleStockSaved(product: Product) {
    setStockProduct(null);
    setProducts((current) =>
      current.map((item) => (item.uid === product.uid ? product : item)),
    );
    setToast({ kind: "success", message: `${product.name} stok hareketi kaydedildi.` });
    try {
      setSummary(await backend.getDashboardSummary());
    } catch {
      // Stok hareketi başarıyla kaydedildi; özet daha sonra yenilenebilir.
    }
  }

  function handlePriceSaved(product: Product) {
    setPriceProduct(null);
    setProducts((current) => current.map((item) => item.uid === product.uid ? product : item));
    setToast({ kind: "success", message: `${product.name} satış fiyatı güncellendi.` });
  }

  function renderPage() {
    switch (currentPage) {
      case "sales":
        return (
          <SalesPage
            onPendingProductConsumed={consumePendingProduct}
            onProductsChanged={refreshData}
            onUnknownBarcode={(barcode) =>
              setProductDialog({ addToSale: true, barcode })
            }
            pendingProduct={pendingSaleProduct}
            products={products}
          />
        );
      case "saleHistory":
        return <SaleHistoryPage />;
      case "products":
        return (
          <ProductsPage
            onAddProduct={() =>
              setProductDialog({ addToSale: false, barcode: "" })
            }
            onBulkMovement={() => setBulkStockOpen(true)}
            onEditPrice={setPriceProduct}
            onEditStock={setStockProduct}
            products={products}
          />
        );
      case "labels":
        return <LabelsPage products={products} />;
      case "reports":
        return <ReportsPage products={products} summary={summary} />;
      case "settings":
        return <SettingsPage backendMode={backendMode} />;
    }
  }

  if (loading) {
    return (
      <div className="startup-state">
        <img alt="" className="startup-state__logo" src="/flownakasa-logo.png" />
        <strong>FlownaKasa hazırlanıyor…</strong>
        <span>Yerel veritabanı ve stok kayıtları kontrol ediliyor.</span>
      </div>
    );
  }

  if (startupError) {
    return (
      <div className="startup-state startup-state--error">
        <strong>Uygulama başlatılamadı</strong>
        <p>{startupError}</p>
        <button
          className="button button--primary"
          onClick={() => window.location.reload()}
          type="button"
        >
          Yeniden dene
        </button>
      </div>
    );
  }

  return (
    <>
      <AppShell
        backendMode={backendMode}
        currentPage={currentPage}
        onNavigate={setCurrentPage}
      >
        {renderPage()}
      </AppShell>

      {productDialog ? (
        <ProductDialog
          initialBarcode={productDialog.barcode}
          key={`${productDialog.addToSale}-${productDialog.barcode}`}
          onClose={() => setProductDialog(null)}
          onCreated={handleProductCreated}
        />
      ) : null}

      {stockProduct ? (
        <StockMovementDialog
          key={stockProduct.uid}
          onClose={() => setStockProduct(null)}
          onSaved={handleStockSaved}
          product={stockProduct}
        />
      ) : null}

      {priceProduct ? <PriceEditDialog onClose={() => setPriceProduct(null)} onSaved={handlePriceSaved} product={priceProduct} /> : null}
      {bulkStockOpen ? <BulkStockDialog onClose={() => setBulkStockOpen(false)} onSaved={refreshData} products={products} /> : null}

      {toast ? (
        <Toast
          kind={toast.kind}
          message={toast.message}
          onDismiss={dismissToast}
        />
      ) : null}
    </>
  );
}

export default App;
