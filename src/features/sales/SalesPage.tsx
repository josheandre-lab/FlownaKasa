import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import type {
  CartLine,
  CompleteSaleResult,
  PaymentMethod,
  Product,
} from "../../domain/types";
import {
  formatCurrency,
  formatQuantity,
  multiplyCentsByMilli,
  parseCurrencyToCents,
} from "../../lib/formatters";
import { backend } from "../../services/backend";
import { QuantityInput } from "./QuantityInput";

interface SalesPageProps {
  onProductsChanged: () => Promise<void>;
  onUnknownBarcode: (barcode: string) => void;
  pendingProduct: Product | null;
  onPendingProductConsumed: () => void;
  products: Product[];
}

function createIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function quantityStep(product: Product): number {
  return product.unit === "KG" ? 100 : 1_000;
}

export function SalesPage({
  onProductsChanged,
  onUnknownBarcode,
  onPendingProductConsumed,
  pendingProduct,
  products,
}: SalesPageProps) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [query, setQuery] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");
  const [receivedInput, setReceivedInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [saleResult, setSaleResult] = useState<CompleteSaleResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const queryRef = useRef("");
  const idempotencyKeyRef = useRef(createIdempotencyKey());

  const focusBarcodeInput = useCallback(() => {
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const clearBarcodeInput = useCallback(() => {
    queryRef.current = "";
    setQuery("");
  }, []);

  const addProduct = useCallback((product: Product) => {
    setCart((current) => {
      const existingIndex = current.findIndex(
        (line) => line.product.uid === product.uid,
      );
      if (existingIndex < 0) {
        return [...current, { product: { ...product }, quantityMilli: 1_000 }];
      }
      return current.map((line, index) =>
        index === existingIndex
          ? {
              ...line,
              quantityMilli:
                line.quantityMilli + quantityStep(line.product),
            }
          : line,
      );
    });
    setError("");
    focusBarcodeInput();
  }, [focusBarcodeInput]);

  useEffect(() => {
    if (pendingProduct) {
      addProduct(pendingProduct);
      onPendingProductConsumed();
    }
  }, [addProduct, onPendingProductConsumed, pendingProduct]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "F2") {
        event.preventDefault();
        inputRef.current?.focus();
      } else if (event.key === "F4") {
        event.preventDefault();
        setPaymentMethod("CASH");
      } else if (event.key === "F5") {
        event.preventDefault();
        setPaymentMethod("CARD");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const restoreScannerFocus = () => {
      if (!saleResult) {
        focusBarcodeInput();
      }
    };
    window.addEventListener("focus", restoreScannerFocus);
    return () => window.removeEventListener("focus", restoreScannerFocus);
  }, [focusBarcodeInput, saleResult]);

  const totalCents = useMemo(
    () =>
      cart.reduce(
        (sum, line) =>
          sum +
          multiplyCentsByMilli(
            line.product.salePriceCents,
            line.quantityMilli,
          ),
        0,
      ),
    [cart],
  );

  const totalQuantityMilli = useMemo(
    () => cart.reduce((sum, line) => sum + line.quantityMilli, 0),
    [cart],
  );

  const criticalProducts = products.filter(
    (product) => product.stockQtyMilli <= product.criticalStockQtyMilli,
  );

  function processBarcode(rawValue = queryRef.current) {
    const normalized = rawValue.trim();
    if (!normalized) {
      focusBarcodeInput();
      return;
    }

    const exact = products.find(
      (product) => product.active && product.barcode === normalized,
    );
    if (exact) {
      addProduct(exact);
      clearBarcodeInput();
      return;
    }

    const matches = products.filter(
      (product) =>
        product.active &&
        product.name.toLocaleLowerCase("tr-TR").includes(
          normalized.toLocaleLowerCase("tr-TR"),
        ),
    );
    if (matches.length === 1) {
      addProduct(matches[0]);
      clearBarcodeInput();
      return;
    }

    if (matches.length > 1) {
      setError("Birden fazla ürün eşleşti. Barkodu okutun veya daha uzun bir ad yazın.");
      return;
    }

    onUnknownBarcode(normalized);
  }

  function submitBarcode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    processBarcode(inputRef.current?.value ?? queryRef.current);
  }

  function changeQuantity(productUid: string, deltaMilli: number) {
    setCart((current) =>
      current.flatMap((line) => {
        if (line.product.uid !== productUid) {
          return [line];
        }
        const nextQuantity = line.quantityMilli + deltaMilli;
        return nextQuantity > 0 ? [{ ...line, quantityMilli: nextQuantity }] : [];
      }),
    );
  }

  function setQuantity(productUid: string, quantityMilli: number) {
    setCart((current) =>
      current.map((line) =>
        line.product.uid === productUid ? { ...line, quantityMilli } : line,
      ),
    );
    setError("");
  }

  function removeLine(productUid: string) {
    setCart((current) =>
      current.filter((line) => line.product.uid !== productUid),
    );
    setError("");
    focusBarcodeInput();
  }

  async function completeSale() {
    setError("");
    if (cart.length === 0) {
      setError("Satışı tamamlamak için sepete ürün ekleyin.");
      return;
    }
    try {
      let receivedCents: number | undefined;
      if (paymentMethod === "CASH") {
        receivedCents = receivedInput.trim()
          ? parseCurrencyToCents(receivedInput)
          : totalCents;
        if (receivedCents < totalCents) {
          throw new Error("Alınan nakit satış toplamından az olamaz.");
        }
      }

      setSubmitting(true);
      const result = await backend.completeSale({
        idempotencyKey: idempotencyKeyRef.current,
        items: cart.map((line) => ({
          productUid: line.product.uid,
          quantityMilli: line.quantityMilli,
          discountCents: 0,
          expectedUnitPriceCents: line.product.salePriceCents,
        })),
        payments: [
          {
            method: paymentMethod,
            amountCents: totalCents,
            ...(receivedCents === undefined ? {} : { receivedCents }),
          },
        ],
      });
      setSaleResult(result);
      setCart([]);
      setReceivedInput("");
      idempotencyKeyRef.current = createIdempotencyKey();
      await onProductsChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Satış tamamlanamadı.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="sales-layout">
      <div className="sales-main">
        <form className="barcode-search" onSubmit={submitBarcode}>
          <Icon name="search" size={25} />
          <input
            autoComplete="off"
            autoFocus
            list="product-suggestions"
            onChange={(event) => {
              queryRef.current = event.target.value;
              setQuery(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                processBarcode(event.currentTarget.value);
              }
            }}
            placeholder="Barkod okutun veya ürün arayın"
            ref={inputRef}
            value={query}
          />
          <kbd>F2</kbd>
          <datalist id="product-suggestions">
            {products.slice(0, 30).map((product) => (
              <option key={product.uid} value={product.name}>
                {product.barcode}
              </option>
            ))}
          </datalist>
        </form>

        <div className="cart-panel">
          <div className="cart-table__header">
            <span>Ürün</span>
            <span>Adet</span>
            <span>Birim fiyat</span>
            <span>Toplam</span>
            <span className="sr-only">İşlem</span>
          </div>
          <div className="cart-table__body">
            {cart.map((line) => {
              const step = quantityStep(line.product);
              const lineTotal = multiplyCentsByMilli(
                line.product.salePriceCents,
                line.quantityMilli,
              );
              const lineInsufficient =
                line.quantityMilli > line.product.stockQtyMilli;
              return (
                <div
                  className={
                    lineInsufficient
                      ? "cart-row cart-row--negative-stock"
                      : "cart-row"
                  }
                  key={line.product.uid}
                >
                  <span className="product-cell">
                    <strong>{line.product.name}</strong>
                    <small>
                      {line.product.barcode} • Stok {formatQuantity(line.product.stockQtyMilli)}
                      {lineInsufficient
                        ? ` • Satış sonrası ${formatQuantity(
                            line.product.stockQtyMilli - line.quantityMilli,
                          )}`
                        : ""}
                    </small>
                  </span>
                  <span className="quantity-control">
                    <button
                      aria-label={`${line.product.name} miktarını azalt`}
                      onClick={() => changeQuantity(line.product.uid, -step)}
                      type="button"
                    >
                      −
                    </button>
                    <QuantityInput
                      label={line.product.name}
                      onCommit={(quantityMilli) =>
                        setQuantity(line.product.uid, quantityMilli)
                      }
                      onInvalid={setError}
                      quantityMilli={line.quantityMilli}
                    />
                    <button
                      aria-label={`${line.product.name} miktarını artır`}
                      onClick={() => changeQuantity(line.product.uid, step)}
                      type="button"
                    >
                      +
                    </button>
                  </span>
                  <span className="number-cell unit-price-cell">
                    {formatCurrency(line.product.salePriceCents)}
                  </span>
                  <strong className="number-cell line-total-cell">{formatCurrency(lineTotal)}</strong>
                  <button
                    aria-label={`${line.product.name} ürününü sepetten sil`}
                    className="icon-button icon-button--danger"
                    onClick={() => removeLine(line.product.uid)}
                    type="button"
                  >
                    <Icon name="trash" size={18} />
                  </button>
                </div>
              );
            })}
            {cart.length === 0 ? (
              <div className="empty-state empty-state--cart">
                <Icon name="cart" size={34} />
                <strong>Satışa hazır</strong>
                <span>Barkodu okutun; okuyucu Enter gönderdiğinde ürün eklenir.</span>
              </div>
            ) : null}
          </div>
          <footer className="cart-table__footer">
            <span>{cart.length} ürün satırı</span>
            <span>Toplam miktar: {formatQuantity(totalQuantityMilli)}</span>
          </footer>
        </div>

        <button
          className="critical-stock-alert"
          onClick={() => setError(
            criticalProducts.length
              ? `${criticalProducts.length} ürün kritik stok seviyesinde: ${criticalProducts
                  .slice(0, 3)
                  .map((product) => product.name)
                  .join(", ")}`
              : "Kritik stokta ürün yok.",
          )}
          type="button"
        >
          <Icon name="alert" />
          <span>
            <strong>Kritik stok uyarısı:</strong>{" "}
            {criticalProducts.length} ürün eşik seviyesinde veya altında.
          </span>
          <span className="critical-stock-alert__action">
            Detaylar <Icon name="arrow" size={17} />
          </span>
        </button>

        <div className="quick-products" aria-label="Hızlı ürünler">
          {products.slice(0, 5).map((product) => (
            <button key={product.uid} onClick={() => addProduct(product)} type="button">
              <span>{product.name}</span>
              <strong>{formatCurrency(product.salePriceCents)}</strong>
            </button>
          ))}
        </div>
      </div>

      <aside className="checkout-panel">
        <div className="checkout-panel__summary">
          <div><span>Ara toplam</span><strong>{formatCurrency(totalCents)}</strong></div>
          <div><span>İndirim</span><strong>{formatCurrency(0)}</strong></div>
        </div>
        <div className="checkout-panel__total">
          <span>TOPLAM</span>
          <strong>{formatCurrency(totalCents)}</strong>
          <small>KDV dahil</small>
        </div>

        <div className="payment-methods" aria-label="Ödeme türü">
          <button
            aria-pressed={paymentMethod === "CASH"}
            className={paymentMethod === "CASH" ? "payment-method payment-method--active" : "payment-method"}
            onClick={() => setPaymentMethod("CASH")}
            type="button"
          >
            <Icon name="cash" size={25} />
            <span>Nakit</span>
            <kbd>F4</kbd>
          </button>
          <button
            aria-pressed={paymentMethod === "CARD"}
            className={paymentMethod === "CARD" ? "payment-method payment-method--active" : "payment-method"}
            onClick={() => setPaymentMethod("CARD")}
            type="button"
          >
            <Icon name="card" size={25} />
            <span>Kart</span>
            <kbd>F5</kbd>
          </button>
        </div>

        {paymentMethod === "CASH" ? (
          <label className="field checkout-received">
            <span>Alınan nakit (boşsa tam tutar)</span>
            <input
              inputMode="decimal"
              onChange={(event) => setReceivedInput(event.target.value)}
              placeholder={totalCents ? formatCurrency(totalCents) : "0,00 TL"}
              value={receivedInput}
            />
          </label>
        ) : (
          <p className="device-note">
            Kart seçimi yalnız ödeme türünü kaydeder; fiziksel POS cihazına bağlanmaz.
          </p>
        )}

        {error ? <p className="checkout-error" role="alert">{error}</p> : null}

        <button
          className="complete-sale-button"
          disabled={submitting || cart.length === 0}
          onClick={completeSale}
          type="button"
        >
          <Icon name="check" size={24} />
          {submitting ? "Kaydediliyor…" : "Satışı tamamla"}
        </button>

        <div className="checkout-panel__footer">
          <Icon name="database" size={18} />
          <span>Satış ve stok tek transaction içinde kaydedilir.</span>
        </div>
      </aside>

      {saleResult ? (
        <Modal
          description={`Satış no: ${saleResult.saleNo}`}
          onClose={() => {
            setSaleResult(null);
            inputRef.current?.focus();
          }}
          title="Satış tamamlandı"
          width="small"
        >
          <div className="sale-success">
            <span className="sale-success__icon"><Icon name="check" size={34} /></span>
            <div><span>Tahsil edilen</span><strong>{formatCurrency(saleResult.totalCents)}</strong></div>
            {saleResult.changeCents > 0 ? (
              <div><span>Para üstü</span><strong>{formatCurrency(saleResult.changeCents)}</strong></div>
            ) : null}
            <button
              className="button button--primary button--full"
              onClick={() => {
                setSaleResult(null);
                inputRef.current?.focus();
              }}
              type="button"
            >
              Yeni satış
            </button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
