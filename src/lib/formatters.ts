import type { ProductUnit } from "../domain/types";

const currencyFormatter = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const quantityFormatter = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 3,
});

const dateTimeFormatter = new Intl.DateTimeFormat("tr-TR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatCurrency(cents: number): string {
  return currencyFormatter.format(cents / 100);
}

export function formatQuantity(quantityMilli: number): string {
  return quantityFormatter.format(quantityMilli / 1_000);
}

export function formatDateTime(timestampMs: number): string {
  return dateTimeFormatter.format(new Date(timestampMs));
}

export function unitLabel(unit: ProductUnit): string {
  const labels: Record<ProductUnit, string> = {
    PIECE: "Adet",
    KG: "Kg",
    LITER: "Litre",
    PACK: "Paket",
  };
  return labels[unit];
}

export function multiplyCentsByMilli(
  unitPriceCents: number,
  quantityMilli: number,
): number {
  const numerator =
    BigInt(unitPriceCents) * BigInt(quantityMilli) + BigInt(500);
  const result = numerator / BigInt(1_000);
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("Tutar güvenli hesaplama sınırını aşıyor.");
  }
  return Number(result);
}

function normalizeDecimalParts(value: string, scale: number): bigint {
  const compact = value.trim().replace(/\s+/g, "");
  if (!compact) {
    throw new Error("Bir değer girin.");
  }

  const separatorIndex = Math.max(
    compact.lastIndexOf(","),
    compact.lastIndexOf("."),
  );
  const integerRaw = separatorIndex >= 0 ? compact.slice(0, separatorIndex) : compact;
  const fractionRaw = separatorIndex >= 0 ? compact.slice(separatorIndex + 1) : "";
  const integerPart = integerRaw.replace(/[.,]/g, "");

  if (!/^\d+$/.test(integerPart) || !/^\d*$/.test(fractionRaw)) {
    throw new Error("Geçerli bir sayı girin.");
  }
  if (fractionRaw.length > scale) {
    throw new Error(`En fazla ${scale} ondalık basamak girilebilir.`);
  }

  const paddedFraction = fractionRaw.padEnd(scale, "0");
  return BigInt(integerPart) * BigInt(10 ** scale) + BigInt(paddedFraction || "0");
}

function toSafeInteger(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("Değer izin verilen sınırı aşıyor.");
  }
  return Number(value);
}

export function parseCurrencyToCents(value: string): number {
  return toSafeInteger(normalizeDecimalParts(value, 2));
}

export function parseQuantityToMilli(value: string): number {
  return toSafeInteger(normalizeDecimalParts(value, 3));
}

export function centsToInput(cents: number): string {
  return `${Math.trunc(cents / 100)},${String(cents % 100).padStart(2, "0")}`;
}

export function quantityMilliToInput(quantityMilli: number): string {
  const integerPart = Math.trunc(quantityMilli / 1_000);
  const fraction = String(quantityMilli % 1_000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return fraction ? `${integerPart},${fraction}` : String(integerPart);
}
