export type AppPage =
  | "sales"
  | "saleHistory"
  | "products"
  | "labels"
  | "reports"
  | "settings";

export type ProductUnit = "PIECE" | "KG" | "LITER" | "PACK";

export type PaymentMethod = "CASH" | "CARD";

export type StockMovementType =
  | "PURCHASE"
  | "SUPPLIER_RETURN"
  | "ADJUSTMENT_PLUS"
  | "ADJUSTMENT_MINUS";

export interface Product {
  id: number;
  uid: string;
  barcode: string;
  name: string;
  category: string;
  brand: string;
  unit: ProductUnit;
  purchasePriceCents: number;
  salePriceCents: number;
  vatBps: number;
  stockQtyMilli: number;
  criticalStockQtyMilli: number;
  active: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DashboardSummary {
  activeProductCount: number;
  criticalProductCount: number;
  totalStockValueCents: number;
  todaySalesCents: number;
  todaySalesCount: number;
}

export interface CreateProductInput {
  barcode: string;
  name: string;
  category: string;
  brand: string;
  unit: ProductUnit;
  purchasePriceCents: number;
  salePriceCents: number;
  vatBps: number;
  initialStockQtyMilli: number;
  criticalStockQtyMilli: number;
}

export interface UpdateProductPriceInput {
  productUid: string;
  salePriceCents: number;
}

export interface StockMovementInput {
  productUid: string;
  movementType: StockMovementType;
  quantityDeltaMilli: number;
  unitCostCents?: number;
  note?: string;
  idempotencyKey: string;
}

export interface SaleItemInput {
  productUid: string;
  quantityMilli: number;
  discountCents: number;
  expectedUnitPriceCents?: number;
}

export interface SalePaymentInput {
  method: PaymentMethod;
  amountCents: number;
  receivedCents?: number;
  reference?: string;
}

export interface CompleteSaleInput {
  idempotencyKey: string;
  items: SaleItemInput[];
  payments: SalePaymentInput[];
  terminalUid?: string;
}

export interface CompleteSaleResult {
  saleUid: string;
  saleNo: string;
  totalCents: number;
  changeCents: number;
}

export interface SaleHistoryItem {
  productName: string;
  barcode: string;
  quantityMilli: number;
  unit: ProductUnit;
  unitPriceCents: number;
  totalCents: number;
}

export interface SaleHistoryPayment {
  method: PaymentMethod;
  amountCents: number;
}

export interface SaleHistoryEntry {
  saleUid: string;
  saleNo: string;
  completedAtMs: number;
  cashierName: string;
  totalCents: number;
  items: SaleHistoryItem[];
  payments: SaleHistoryPayment[];
}

export interface CartLine {
  product: Product;
  quantityMilli: number;
}

export type BackendMode = "desktop" | "preview";
