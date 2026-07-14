import type {
  CompleteSaleInput,
  CompleteSaleResult,
  CreateProductInput,
  DashboardSummary,
  Product,
  SaleHistoryEntry,
  StockMovementInput,
  UpdateProductPriceInput,
} from "../domain/types";
import { multiplyCentsByMilli } from "../lib/formatters";

let products: Product[] = [];
let todaySalesCents = 0;
let todaySalesCount = 0;
let saleCounter = 1;
let sales: SaleHistoryEntry[] = [];

function newUid(prefix: string): string {
  const suffix =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${suffix}`;
}

function cloneProducts(): Product[] {
  return products.map((product) => ({ ...product }));
}

function findProduct(productUid: string): Product {
  const product = products.find((item) => item.uid === productUid);
  if (!product) {
    throw new Error("Ürün bulunamadı.");
  }
  return product;
}

export const demoBackend = {
  async getDashboardSummary(): Promise<DashboardSummary> {
    const activeProducts = products.filter((product) => product.active);
    return {
      activeProductCount: activeProducts.length,
      criticalProductCount: activeProducts.filter(
        (product) => product.stockQtyMilli <= product.criticalStockQtyMilli,
      ).length,
      totalStockValueCents: activeProducts.reduce(
        (sum, product) =>
          sum +
          multiplyCentsByMilli(
            product.purchasePriceCents,
            product.stockQtyMilli,
          ),
        0,
      ),
      todaySalesCents,
      todaySalesCount,
    };
  },

  async listProducts(): Promise<Product[]> {
    return cloneProducts();
  },

  async listSales(): Promise<SaleHistoryEntry[]> {
    return structuredClone(sales);
  },

  async createProduct(input: CreateProductInput): Promise<Product> {
    const barcode = input.barcode.trim();
    if (products.some((product) => product.barcode === barcode)) {
      throw new Error("Bu barkod başka bir üründe kullanılıyor.");
    }
    if (!barcode || !input.name.trim()) {
      throw new Error("Barkod ve ürün adı zorunludur.");
    }

    const timestamp = Date.now();
    const product: Product = {
      id: Math.max(0, ...products.map((item) => item.id)) + 1,
      uid: newUid("product"),
      barcode,
      name: input.name.trim(),
      category: input.category.trim(),
      brand: input.brand.trim(),
      unit: input.unit,
      purchasePriceCents: input.purchasePriceCents,
      salePriceCents: input.salePriceCents,
      vatBps: input.vatBps,
      stockQtyMilli: input.initialStockQtyMilli,
      criticalStockQtyMilli: input.criticalStockQtyMilli,
      active: true,
      createdAtMs: timestamp,
      updatedAtMs: timestamp,
    };
    products = [product, ...products];
    return { ...product };
  },

  async recordStockMovement(input: StockMovementInput): Promise<Product> {
    const product = findProduct(input.productUid);
    const delta = input.quantityDeltaMilli;
    const nextStock = product.stockQtyMilli + delta;
    product.stockQtyMilli = nextStock;
    product.updatedAtMs = Date.now();
    return { ...product };
  },

  async updateProductPrice(input: UpdateProductPriceInput): Promise<Product> {
    const product = findProduct(input.productUid);
    if (!Number.isSafeInteger(input.salePriceCents) || input.salePriceCents < 0) {
      throw new Error("Satış fiyatı geçersiz.");
    }
    product.salePriceCents = input.salePriceCents;
    product.updatedAtMs = Date.now();
    return { ...product };
  },

  async completeSale(input: CompleteSaleInput): Promise<CompleteSaleResult> {
    if (input.items.length === 0) {
      throw new Error("Boş satış tamamlanamaz.");
    }

    let totalCents = 0;
    for (const line of input.items) {
      const product = findProduct(line.productUid);
      if (!product.active) {
        throw new Error(`${product.name} satışa kapalı.`);
      }
      totalCents += multiplyCentsByMilli(
        product.salePriceCents,
        line.quantityMilli,
      );
    }

    const paidCents = input.payments.reduce(
      (sum, payment) => sum + payment.amountCents,
      0,
    );
    if (paidCents !== totalCents) {
      throw new Error("Ödeme toplamı satış toplamına eşit olmalı.");
    }

    for (const line of input.items) {
      const product = findProduct(line.productUid);
      product.stockQtyMilli -= line.quantityMilli;
      product.updatedAtMs = Date.now();
    }

    const cashPayment = input.payments.find(
      (payment) => payment.method === "CASH",
    );
    const receivedCents = cashPayment?.receivedCents ?? cashPayment?.amountCents ?? 0;
    const changeCents = cashPayment
      ? Math.max(0, receivedCents - cashPayment.amountCents)
      : 0;
    const saleNo = `K1-${new Date().getFullYear()}-${String(saleCounter).padStart(6, "0")}`;
    saleCounter += 1;
    const completedAtMs = Date.now();
    const saleUid = newUid("sale");
    sales = [{
      saleUid,
      saleNo,
      completedAtMs,
      cashierName: "",
      totalCents,
      items: input.items.map((line) => {
        const product = findProduct(line.productUid);
        return {
          productName: product.name,
          barcode: product.barcode,
          quantityMilli: line.quantityMilli,
          unit: product.unit,
          unitPriceCents: product.salePriceCents,
          totalCents: multiplyCentsByMilli(product.salePriceCents, line.quantityMilli),
        };
      }),
      payments: input.payments.map((payment) => ({
        method: payment.method,
        amountCents: payment.amountCents,
      })),
    }, ...sales];
    todaySalesCents += totalCents;
    todaySalesCount += 1;

    return {
      saleUid,
      saleNo,
      totalCents,
      changeCents,
    };
  },
};
