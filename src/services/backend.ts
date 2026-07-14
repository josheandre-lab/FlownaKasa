import { invoke } from "@tauri-apps/api/core";
import type {
  BackendMode,
  CompleteSaleInput,
  CompleteSaleResult,
  CreateProductInput,
  DashboardSummary,
  Product,
  SaleHistoryEntry,
  StockMovementInput,
  UpdateProductPriceInput,
} from "../domain/types";
import { demoBackend } from "./demoBackend";

function isTauriRuntime(): boolean {
  return "__TAURI_INTERNALS__" in window;
}

export function getBackendMode(): BackendMode {
  return isTauriRuntime() ? "desktop" : "preview";
}

export const backend = {
  getDashboardSummary(): Promise<DashboardSummary> {
    return isTauriRuntime()
      ? invoke<DashboardSummary>("get_dashboard_summary")
      : demoBackend.getDashboardSummary();
  },

  listProducts(): Promise<Product[]> {
    return isTauriRuntime()
      ? invoke<Product[]>("list_products")
      : demoBackend.listProducts();
  },

  listSales(): Promise<SaleHistoryEntry[]> {
    return isTauriRuntime()
      ? invoke<SaleHistoryEntry[]>("list_sales")
      : demoBackend.listSales();
  },

  createProduct(input: CreateProductInput): Promise<Product> {
    return isTauriRuntime()
      ? invoke<Product>("create_product", { input })
      : demoBackend.createProduct(input);
  },

  updateProductPrice(input: UpdateProductPriceInput): Promise<Product> {
    return isTauriRuntime()
      ? invoke<Product>("update_product_price", { input })
      : demoBackend.updateProductPrice(input);
  },

  recordStockMovement(input: StockMovementInput): Promise<Product> {
    return isTauriRuntime()
      ? invoke<Product>("record_stock_movement", { input })
      : demoBackend.recordStockMovement(input);
  },

  completeSale(input: CompleteSaleInput): Promise<CompleteSaleResult> {
    return isTauriRuntime()
      ? invoke<CompleteSaleResult>("complete_sale", { input })
      : demoBackend.completeSale(input);
  },
};
