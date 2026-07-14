use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductDto {
    pub id: i64,
    pub uid: String,
    pub barcode: String,
    pub name: String,
    pub category: String,
    pub brand: String,
    pub unit: String,
    pub purchase_price_cents: i64,
    pub sale_price_cents: i64,
    pub vat_bps: i64,
    pub stock_qty_milli: i64,
    pub critical_stock_qty_milli: i64,
    pub active: bool,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateProductInput {
    pub barcode: String,
    pub name: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub brand: String,
    #[serde(default = "default_unit")]
    pub unit: String,
    #[serde(default)]
    pub purchase_price_cents: i64,
    #[serde(default)]
    pub sale_price_cents: i64,
    #[serde(default)]
    pub vat_bps: i64,
    #[serde(default)]
    pub initial_stock_qty_milli: i64,
    #[serde(default)]
    pub critical_stock_qty_milli: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateProductPriceInput {
    pub product_uid: String,
    pub sale_price_cents: i64,
}

fn default_unit() -> String {
    "PIECE".to_owned()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardSummary {
    pub active_product_count: i64,
    pub critical_product_count: i64,
    pub total_stock_value_cents: i64,
    pub today_sales_cents: i64,
    pub today_sales_count: i64,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum StockMovementType {
    OpeningBalance,
    Purchase,
    Sale,
    CustomerReturn,
    SupplierReturn,
    SaleVoid,
    AdjustmentPlus,
    AdjustmentMinus,
}

impl StockMovementType {
    pub fn as_db_str(self) -> &'static str {
        match self {
            Self::OpeningBalance => "OPENING_BALANCE",
            Self::Purchase => "PURCHASE",
            Self::Sale => "SALE",
            Self::CustomerReturn => "CUSTOMER_RETURN",
            Self::SupplierReturn => "SUPPLIER_RETURN",
            Self::SaleVoid => "SALE_VOID",
            Self::AdjustmentPlus => "ADJUSTMENT_PLUS",
            Self::AdjustmentMinus => "ADJUSTMENT_MINUS",
        }
    }

    pub fn requires_positive_delta(self) -> bool {
        matches!(
            self,
            Self::OpeningBalance
                | Self::Purchase
                | Self::CustomerReturn
                | Self::SaleVoid
                | Self::AdjustmentPlus
        )
    }

    pub fn is_manual(self) -> bool {
        matches!(
            self,
            Self::Purchase | Self::SupplierReturn | Self::AdjustmentPlus | Self::AdjustmentMinus
        )
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordStockMovementInput {
    pub product_uid: String,
    pub movement_type: StockMovementType,
    pub quantity_delta_milli: i64,
    pub unit_cost_cents: Option<i64>,
    pub note: Option<String>,
    pub idempotency_key: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StockMovementResult {
    pub movement_uid: String,
    pub product_uid: String,
    pub stock_qty_milli: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CompleteSaleInput {
    pub idempotency_key: String,
    pub items: Vec<SaleItemInput>,
    pub payments: Vec<SalePaymentInput>,
    pub terminal_uid: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaleItemInput {
    pub product_uid: String,
    pub quantity_milli: i64,
    #[serde(default)]
    pub discount_cents: i64,
    pub expected_unit_price_cents: Option<i64>,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PaymentMethod {
    Cash,
    Card,
    OnAccount,
    GiftVoucher,
}

impl PaymentMethod {
    pub fn as_db_str(self) -> &'static str {
        match self {
            Self::Cash => "CASH",
            Self::Card => "CARD",
            Self::OnAccount => "ON_ACCOUNT",
            Self::GiftVoucher => "GIFT_VOUCHER",
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SalePaymentInput {
    pub method: PaymentMethod,
    pub amount_cents: i64,
    pub received_cents: Option<i64>,
    pub reference: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompleteSaleResult {
    pub sale_uid: String,
    pub sale_no: String,
    pub total_cents: i64,
    pub change_cents: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleHistoryItemDto {
    pub product_name: String,
    pub barcode: String,
    pub quantity_milli: i64,
    pub unit: String,
    pub unit_price_cents: i64,
    pub total_cents: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleHistoryPaymentDto {
    pub method: PaymentMethod,
    pub amount_cents: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleHistoryEntryDto {
    pub sale_uid: String,
    pub sale_no: String,
    pub completed_at_ms: i64,
    pub cashier_name: String,
    pub total_cents: i64,
    pub items: Vec<SaleHistoryItemDto>,
    pub payments: Vec<SaleHistoryPaymentDto>,
}
