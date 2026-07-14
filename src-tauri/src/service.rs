use std::{
    collections::HashSet,
    time::{SystemTime, UNIX_EPOCH},
};

use rusqlite::{params, ErrorCode, TransactionBehavior};
use serde::Serialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::{
    db::Database,
    error::{AppError, AppResult},
    models::{
        CompleteSaleInput, CompleteSaleResult, CreateProductInput, DashboardSummary, PaymentMethod,
        ProductDto, RecordStockMovementInput, SaleHistoryEntryDto, StockMovementResult,
        StockMovementType, UpdateProductPriceInput,
    },
    repository::{self, ActorRecord, NewAudit, NewProduct, NewStockMovement},
};

const MAX_MONEY_CENTS: i64 = 9_000_000_000_000;
const MAX_QUANTITY_MILLI: i64 = 9_000_000_000_000;
const MAX_SALE_LINES: usize = 500;
const MAX_PAYMENT_LINES: usize = 16;

#[derive(Debug, Clone)]
pub struct PosService {
    database: Database,
}

#[derive(Debug)]
struct PreparedSaleLine {
    product: ProductDto,
    quantity_milli: i64,
    discount_cents: i64,
    gross_cents: i64,
    tax_cents: i64,
    total_cents: i64,
}

#[derive(Debug)]
struct PreparedPayment {
    method: PaymentMethod,
    amount_cents: i64,
    received_cents: Option<i64>,
    change_cents: i64,
    reference: Option<String>,
}

impl PosService {
    pub fn new(database: Database) -> Self {
        Self { database }
    }

    pub fn list_products(&self) -> AppResult<Vec<ProductDto>> {
        let connection = self.database.connect()?;
        repository::list_products(&connection)
    }

    pub fn list_sales(&self) -> AppResult<Vec<SaleHistoryEntryDto>> {
        let connection = self.database.connect()?;
        repository::list_sales(&connection)
    }

    pub fn get_dashboard_summary(&self) -> AppResult<DashboardSummary> {
        let connection = self.database.connect()?;
        let (active_product_count, critical_product_count) =
            repository::product_dashboard_counts(&connection)?;
        let (today_sales_cents, today_sales_count) = repository::today_sales(&connection)?;

        let mut total_stock_value_cents = 0_i64;
        for (quantity_milli, purchase_price_cents) in
            repository::stock_value_components(&connection)?
        {
            let value = round_signed_ratio(
                i128::from(quantity_milli) * i128::from(purchase_price_cents),
                1_000,
            )?;
            total_stock_value_cents = checked_add(total_stock_value_cents, value)?;
        }

        Ok(DashboardSummary {
            active_product_count,
            critical_product_count,
            total_stock_value_cents,
            today_sales_cents,
            today_sales_count,
        })
    }

    pub fn create_product(&self, input: CreateProductInput) -> AppResult<ProductDto> {
        let barcode = normalize_barcode(&input.barcode)?;
        let name = normalize_required("Ürün adı", &input.name, 200)?;
        let category = normalize_optional("Kategori", &input.category, 100)?;
        let brand = normalize_optional("Marka", &input.brand, 100)?;
        let unit = normalize_unit(&input.unit)?;
        validate_nonnegative_money("Alış fiyatı", input.purchase_price_cents)?;
        validate_nonnegative_money("Satış fiyatı", input.sale_price_cents)?;
        validate_range("KDV", input.vat_bps, 0, 10_000)?;
        validate_range(
            "Başlangıç stoğu",
            input.initial_stock_qty_milli,
            0,
            MAX_QUANTITY_MILLI,
        )?;
        validate_range(
            "Kritik stok seviyesi",
            input.critical_stock_qty_milli,
            0,
            MAX_QUANTITY_MILLI,
        )?;

        let now_ms = now_ms()?;
        let product_uid = new_uid();
        let mut connection = self.database.connect()?;
        let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let actor = resolve_actor(&transaction, None, &["MANAGER", "STOCK_CLERK"])?;

        let product_id = match repository::insert_product(
            &transaction,
            &NewProduct {
                uid: &product_uid,
                barcode: &barcode,
                name: &name,
                category: &category,
                brand: &brand,
                unit: &unit,
                purchase_price_cents: input.purchase_price_cents,
                sale_price_cents: input.sale_price_cents,
                vat_bps: input.vat_bps,
                critical_stock_qty_milli: input.critical_stock_qty_milli,
                now_ms,
            },
        ) {
            Ok(product_id) => product_id,
            Err(AppError::Database(error)) if is_constraint_violation(&error) => {
                return Err(AppError::Conflict(
                    "Bu barkod başka bir üründe zaten kayıtlı".to_owned(),
                ));
            }
            Err(error) => return Err(error),
        };

        if input.initial_stock_qty_milli > 0 {
            repository::update_stock_balance(
                &transaction,
                product_id,
                0,
                input.initial_stock_qty_milli,
                None,
                now_ms,
            )?;

            let movement_uid = new_uid();
            let request_hash = sha256_json(&json!({
                "productUid": &product_uid,
                "movementType": "OPENING_BALANCE",
                "quantityDeltaMilli": input.initial_stock_qty_milli,
                "unitCostCents": input.purchase_price_cents,
            }))?;
            repository::insert_stock_movement(
                &transaction,
                &NewStockMovement {
                    uid: &movement_uid,
                    deduplication_key: &format!("opening:{product_uid}"),
                    request_hash: &request_hash,
                    product_id,
                    movement_type: "OPENING_BALANCE",
                    quantity_delta_milli: input.initial_stock_qty_milli,
                    balance_before_milli: 0,
                    balance_after_milli: input.initial_stock_qty_milli,
                    unit_cost_cents: Some(input.purchase_price_cents),
                    sale_item_id: None,
                    source_type: "PRODUCT",
                    source_uid: &product_uid,
                    actor_user_id: actor.id,
                    note: Some("İlk ürün kaydı"),
                    now_ms,
                },
            )?;
        }

        let product = repository::find_product_by_uid(&transaction, &product_uid)?;
        let product_json = serde_json::to_string(&product)?;
        repository::insert_audit(
            &transaction,
            &NewAudit {
                uid: &new_uid(),
                actor_user_id: Some(actor.id),
                event_type: "PRODUCT_CREATED",
                entity_type: "PRODUCT",
                entity_uid: &product_uid,
                before_json: None,
                after_json: Some(&product_json),
                now_ms,
            },
        )?;

        transaction.commit()?;
        Ok(product)
    }

    pub fn update_product_price(&self, input: UpdateProductPriceInput) -> AppResult<ProductDto> {
        let product_uid = normalize_required("Ürün kimliği", &input.product_uid, 64)?;
        validate_nonnegative_money("Satış fiyatı", input.sale_price_cents)?;
        let now_ms = now_ms()?;
        let mut connection = self.database.connect()?;
        let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let actor = resolve_actor(&transaction, None, &["MANAGER"])?;
        let previous = repository::find_product_by_uid(&transaction, &product_uid)?;
        repository::update_product_sale_price(
            &transaction,
            &product_uid,
            input.sale_price_cents,
            now_ms,
        )?;
        let product = repository::find_product_by_uid(&transaction, &product_uid)?;
        let before_json = serde_json::to_string(&previous)?;
        let after_json = serde_json::to_string(&product)?;
        repository::insert_audit(
            &transaction,
            &NewAudit {
                uid: &new_uid(),
                actor_user_id: Some(actor.id),
                event_type: "PRODUCT_PRICE_UPDATED",
                entity_type: "PRODUCT",
                entity_uid: &product_uid,
                before_json: Some(&before_json),
                after_json: Some(&after_json),
                now_ms,
            },
        )?;
        transaction.commit()?;
        Ok(product)
    }

    pub fn record_stock_movement(
        &self,
        input: RecordStockMovementInput,
    ) -> AppResult<StockMovementResult> {
        if !input.movement_type.is_manual() {
            return Err(AppError::Validation(
                "Bu hareket tipi yalnız ilgili satış/iade servisi tarafından oluşturulabilir"
                    .to_owned(),
            ));
        }
        validate_stock_delta(input.movement_type, input.quantity_delta_milli)?;
        if let Some(unit_cost_cents) = input.unit_cost_cents {
            validate_nonnegative_money("Birim maliyet", unit_cost_cents)?;
        }

        let product_uid = normalize_required("Ürün kimliği", &input.product_uid, 64)?;
        let note = normalize_optional_option("Açıklama", input.note.as_deref(), 500)?;
        let idempotency_key = normalize_required("İşlem anahtarı", &input.idempotency_key, 128)?;
        let request_hash = sha256_json(&json!({
            "productUid": &product_uid,
            "movementType": input.movement_type.as_db_str(),
            "quantityDeltaMilli": input.quantity_delta_milli,
            "unitCostCents": input.unit_cost_cents,
            "note": note.as_deref(),
        }))?;

        let now_ms = now_ms()?;
        let mut connection = self.database.connect()?;
        let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let actor = resolve_actor(&transaction, None, &["MANAGER", "STOCK_CLERK"])?;

        if let Some(existing) =
            repository::find_stock_movement_by_key(&transaction, &idempotency_key)?
        {
            if existing.request_hash != request_hash {
                return Err(AppError::Conflict(
                    "İşlem anahtarı daha önce farklı bir stok hareketinde kullanıldı".to_owned(),
                ));
            }
            transaction.commit()?;
            return Ok(StockMovementResult {
                movement_uid: existing.movement_uid,
                product_uid: existing.product_uid,
                stock_qty_milli: existing.balance_after_milli,
            });
        }

        let product = repository::find_product_by_uid(&transaction, &product_uid)?;
        if !product.active {
            return Err(AppError::Validation(
                "Pasif üründe stok hareketi oluşturulamaz".to_owned(),
            ));
        }
        let balance_after_milli = product
            .stock_qty_milli
            .checked_add(input.quantity_delta_milli)
            .ok_or(AppError::NumericOverflow)?;
        if balance_after_milli < 0 && input.quantity_delta_milli < 0 {
            return Err(AppError::Validation(format!(
                "Yetersiz stok: mevcut {}",
                product.stock_qty_milli
            )));
        }
        if balance_after_milli > MAX_QUANTITY_MILLI {
            return Err(AppError::Validation(
                "Stok miktarı desteklenen üst sınırı aşıyor".to_owned(),
            ));
        }

        let movement_unit_cost_cents = input.unit_cost_cents.or_else(|| {
            (input.movement_type == StockMovementType::Purchase)
                .then_some(product.purchase_price_cents)
        });
        let updated_purchase_price_cents = if input.movement_type == StockMovementType::Purchase {
            let incoming_cost = movement_unit_cost_cents.unwrap_or(product.purchase_price_cents);
            if product.stock_qty_milli <= 0 {
                Some(incoming_cost)
            } else {
                Some(round_nonnegative_ratio(
                    i128::from(product.stock_qty_milli) * i128::from(product.purchase_price_cents)
                        + i128::from(input.quantity_delta_milli) * i128::from(incoming_cost),
                    i128::from(balance_after_milli),
                )?)
            }
        } else {
            None
        };

        repository::update_stock_balance(
            &transaction,
            product.id,
            product.stock_qty_milli,
            balance_after_milli,
            updated_purchase_price_cents,
            now_ms,
        )?;
        let movement_uid = new_uid();
        repository::insert_stock_movement(
            &transaction,
            &NewStockMovement {
                uid: &movement_uid,
                deduplication_key: &idempotency_key,
                request_hash: &request_hash,
                product_id: product.id,
                movement_type: input.movement_type.as_db_str(),
                quantity_delta_milli: input.quantity_delta_milli,
                balance_before_milli: product.stock_qty_milli,
                balance_after_milli,
                unit_cost_cents: movement_unit_cost_cents,
                sale_item_id: None,
                source_type: "MANUAL",
                source_uid: &movement_uid,
                actor_user_id: actor.id,
                note: note.as_deref(),
                now_ms,
            },
        )?;

        let audit_json = serde_json::to_string(&json!({
            "movementUid": &movement_uid,
            "productUid": &product_uid,
            "movementType": input.movement_type.as_db_str(),
            "quantityDeltaMilli": input.quantity_delta_milli,
            "balanceBeforeMilli": product.stock_qty_milli,
            "balanceAfterMilli": balance_after_milli,
            "previousPurchasePriceCents": product.purchase_price_cents,
            "updatedPurchasePriceCents": updated_purchase_price_cents,
        }))?;
        repository::insert_audit(
            &transaction,
            &NewAudit {
                uid: &new_uid(),
                actor_user_id: Some(actor.id),
                event_type: "STOCK_MOVEMENT_RECORDED",
                entity_type: "STOCK_MOVEMENT",
                entity_uid: &movement_uid,
                before_json: None,
                after_json: Some(&audit_json),
                now_ms,
            },
        )?;

        transaction.commit()?;
        Ok(StockMovementResult {
            movement_uid,
            product_uid,
            stock_qty_milli: balance_after_milli,
        })
    }

    pub fn complete_sale(&self, input: CompleteSaleInput) -> AppResult<CompleteSaleResult> {
        let mut request = normalize_sale_request(input)?;
        if request.items.is_empty() {
            return Err(AppError::Validation("Sepet boş".to_owned()));
        }
        if request.items.len() > MAX_SALE_LINES {
            return Err(AppError::Validation(format!(
                "Bir satış en fazla {MAX_SALE_LINES} kalem içerebilir"
            )));
        }
        if request.payments.is_empty() || request.payments.len() > MAX_PAYMENT_LINES {
            return Err(AppError::Validation(format!(
                "Ödeme satırı sayısı 1 ile {MAX_PAYMENT_LINES} arasında olmalı"
            )));
        }

        let request_hash = sha256_json(&request)?;
        let now_ms = now_ms()?;
        let mut connection = self.database.connect()?;
        let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;

        if let Some(existing) =
            repository::find_sale_by_idempotency_key(&transaction, &request.idempotency_key)?
        {
            if existing.request_hash != request_hash {
                return Err(AppError::Conflict(
                    "İşlem anahtarı daha önce farklı bir satışta kullanıldı".to_owned(),
                ));
            }
            transaction.commit()?;
            return Ok(existing.result);
        }

        let cashier = resolve_actor(&transaction, None, &["CASHIER", "MANAGER"])?;
        let terminal = repository::find_terminal(&transaction, request.terminal_uid.as_deref())?;

        let mut seen_products = HashSet::with_capacity(request.items.len());
        let mut prepared_lines = Vec::with_capacity(request.items.len());
        let mut subtotal_cents = 0_i64;
        let mut discount_cents = 0_i64;
        let mut tax_cents = 0_i64;
        let mut total_cents = 0_i64;

        for item in &request.items {
            if !seen_products.insert(item.product_uid.clone()) {
                return Err(AppError::Validation(
                    "Aynı ürün ayrı satış satırlarında bulunamaz; miktarları birleştirin"
                        .to_owned(),
                ));
            }
            validate_range("Satış miktarı", item.quantity_milli, 1, MAX_QUANTITY_MILLI)?;
            validate_nonnegative_money("Satır indirimi", item.discount_cents)?;

            let product = repository::find_product_by_uid(&transaction, &item.product_uid)?;
            if !product.active {
                return Err(AppError::Validation(format!(
                    "{} ürünü pasif",
                    product.name
                )));
            }
            if let Some(expected_price) = item.expected_unit_price_cents {
                validate_nonnegative_money("Beklenen ürün fiyatı", expected_price)?;
                if expected_price != product.sale_price_cents {
                    return Err(AppError::Conflict(format!(
                        "{} ürününün fiyatı değişti; sepeti yenileyin",
                        product.name
                    )));
                }
            }
            let gross_cents = round_nonnegative_ratio(
                i128::from(product.sale_price_cents) * i128::from(item.quantity_milli),
                1_000,
            )?;
            if item.discount_cents > gross_cents {
                return Err(AppError::Validation(format!(
                    "{} satır indirimi satır tutarını aşamaz",
                    product.name
                )));
            }
            let line_total_cents = gross_cents - item.discount_cents;
            let line_tax_cents = inclusive_tax_cents(line_total_cents, product.vat_bps)?;

            subtotal_cents = checked_add(subtotal_cents, gross_cents)?;
            discount_cents = checked_add(discount_cents, item.discount_cents)?;
            tax_cents = checked_add(tax_cents, line_tax_cents)?;
            total_cents = checked_add(total_cents, line_total_cents)?;
            prepared_lines.push(PreparedSaleLine {
                product,
                quantity_milli: item.quantity_milli,
                discount_cents: item.discount_cents,
                gross_cents,
                tax_cents: line_tax_cents,
                total_cents: line_total_cents,
            });
        }

        if total_cents <= 0 {
            return Err(AppError::Validation(
                "Satış toplamı sıfırdan büyük olmalı".to_owned(),
            ));
        }
        validate_nonnegative_money("Satış ara toplamı", subtotal_cents)?;
        validate_nonnegative_money("Satış indirimi", discount_cents)?;
        validate_nonnegative_money("Satış vergisi", tax_cents)?;
        validate_nonnegative_money("Satış toplamı", total_cents)?;

        let mut prepared_payments = Vec::with_capacity(request.payments.len());
        let mut payment_total_cents = 0_i64;
        let mut total_change_cents = 0_i64;
        for payment in request.payments.drain(..) {
            validate_range("Ödeme tutarı", payment.amount_cents, 1, MAX_MONEY_CENTS)?;
            let (received_cents, change_cents) = match payment.method {
                PaymentMethod::Cash => {
                    let received = payment.received_cents.ok_or_else(|| {
                        AppError::Validation("Nakit ödemede alınan tutar zorunludur".to_owned())
                    })?;
                    validate_nonnegative_money("Alınan nakit", received)?;
                    if received < payment.amount_cents {
                        return Err(AppError::Validation(
                            "Alınan nakit ödeme tutarından az olamaz".to_owned(),
                        ));
                    }
                    (Some(received), received - payment.amount_cents)
                }
                _ => {
                    if payment.received_cents.is_some() {
                        return Err(AppError::Validation(
                            "Nakit dışı ödemede alınan nakit alanı gönderilemez".to_owned(),
                        ));
                    }
                    (None, 0)
                }
            };
            payment_total_cents = checked_add(payment_total_cents, payment.amount_cents)?;
            total_change_cents = checked_add(total_change_cents, change_cents)?;
            prepared_payments.push(PreparedPayment {
                method: payment.method,
                amount_cents: payment.amount_cents,
                received_cents,
                change_cents,
                reference: payment.reference,
            });
        }
        if payment_total_cents != total_cents {
            return Err(AppError::Validation(format!(
                "Ödemeler toplamı ({payment_total_cents}) satış toplamına ({total_cents}) eşit olmalı"
            )));
        }

        let sale_uid = new_uid();
        let sale_no = repository::allocate_sale_number(&transaction, &terminal)?;
        transaction.execute(
            "INSERT INTO sales (
                uid, terminal_id, sale_no, idempotency_key, request_hash, status,
                subtotal_cents, discount_cents, tax_cents, total_cents,
                cashier_id, cashier_name_snapshot, created_at_ms, completed_at_ms
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5, 'PENDING', ?6, ?7, ?8, ?9, ?10, ?11, ?12, NULL
             )",
            params![
                &sale_uid,
                terminal.id,
                &sale_no,
                &request.idempotency_key,
                &request_hash,
                subtotal_cents,
                discount_cents,
                tax_cents,
                total_cents,
                cashier.id,
                "",
                now_ms,
            ],
        )?;
        let sale_id = transaction.last_insert_rowid();

        for (index, line) in prepared_lines.iter().enumerate() {
            let line_no = i64::try_from(index + 1).map_err(|_| AppError::NumericOverflow)?;
            let sale_item_uid = new_uid();
            transaction.execute(
                "INSERT INTO sale_items (
                    uid, sale_id, line_no, product_id, barcode_snapshot,
                    product_name_snapshot, unit_snapshot, unit_price_cents,
                    unit_cost_cents, vat_bps_snapshot, quantity_milli,
                    gross_cents, discount_cents, tax_cents, total_cents
                 ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15
                 )",
                params![
                    &sale_item_uid,
                    sale_id,
                    line_no,
                    line.product.id,
                    &line.product.barcode,
                    &line.product.name,
                    &line.product.unit,
                    line.product.sale_price_cents,
                    line.product.purchase_price_cents,
                    line.product.vat_bps,
                    line.quantity_milli,
                    line.gross_cents,
                    line.discount_cents,
                    line.tax_cents,
                    line.total_cents,
                ],
            )?;
            let sale_item_id = transaction.last_insert_rowid();
            let balance_after_milli = line
                .product
                .stock_qty_milli
                .checked_sub(line.quantity_milli)
                .ok_or(AppError::NumericOverflow)?;
            if balance_after_milli < -MAX_QUANTITY_MILLI {
                return Err(AppError::Validation(
                    "Negatif stok miktarı desteklenen alt sınırı aşıyor".to_owned(),
                ));
            }
            repository::update_stock_balance(
                &transaction,
                line.product.id,
                line.product.stock_qty_milli,
                balance_after_milli,
                None,
                now_ms,
            )?;
            let movement_uid = new_uid();
            repository::insert_stock_movement(
                &transaction,
                &NewStockMovement {
                    uid: &movement_uid,
                    deduplication_key: &format!("sale-item:{sale_item_uid}"),
                    request_hash: &request_hash,
                    product_id: line.product.id,
                    movement_type: "SALE",
                    quantity_delta_milli: -line.quantity_milli,
                    balance_before_milli: line.product.stock_qty_milli,
                    balance_after_milli,
                    unit_cost_cents: Some(line.product.purchase_price_cents),
                    sale_item_id: Some(sale_item_id),
                    source_type: "SALE",
                    source_uid: &sale_uid,
                    actor_user_id: cashier.id,
                    note: None,
                    now_ms,
                },
            )?;
        }

        for (index, payment) in prepared_payments.iter().enumerate() {
            let line_no = i64::try_from(index + 1).map_err(|_| AppError::NumericOverflow)?;
            transaction.execute(
                "INSERT INTO sale_payments (
                    uid, sale_id, line_no, method, amount_cents,
                    received_cents, change_cents, reference, created_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    new_uid(),
                    sale_id,
                    line_no,
                    payment.method.as_db_str(),
                    payment.amount_cents,
                    payment.received_cents,
                    payment.change_cents,
                    payment.reference.as_deref(),
                    now_ms,
                ],
            )?;
        }

        let result = CompleteSaleResult {
            sale_uid: sale_uid.clone(),
            sale_no: sale_no.clone(),
            total_cents,
            change_cents: total_change_cents,
        };
        let audit_json = serde_json::to_string(&result)?;
        repository::insert_audit(
            &transaction,
            &NewAudit {
                uid: &new_uid(),
                actor_user_id: Some(cashier.id),
                event_type: "SALE_COMPLETED",
                entity_type: "SALE",
                entity_uid: &sale_uid,
                before_json: None,
                after_json: Some(&audit_json),
                now_ms,
            },
        )?;
        let updated = transaction.execute(
            "UPDATE sales SET status = 'COMPLETED', completed_at_ms = ?1
             WHERE id = ?2 AND status = 'PENDING'",
            params![now_ms, sale_id],
        )?;
        if updated != 1 {
            return Err(AppError::Conflict(
                "Satış durumu tamamlanamadı; işlem geri alındı".to_owned(),
            ));
        }

        transaction.commit()?;
        Ok(result)
    }
}

fn normalize_sale_request(input: CompleteSaleInput) -> AppResult<CompleteSaleInput> {
    let mut request = input;
    request.idempotency_key =
        normalize_required("Satış işlem anahtarı", &request.idempotency_key, 128)?;
    request.terminal_uid =
        normalize_optional_option("Terminal kimliği", request.terminal_uid.as_deref(), 64)?;
    for item in &mut request.items {
        item.product_uid = normalize_required("Ürün kimliği", &item.product_uid, 64)?;
    }
    for payment in &mut request.payments {
        payment.reference =
            normalize_optional_option("Ödeme referansı", payment.reference.as_deref(), 128)?;
    }
    Ok(request)
}

fn resolve_actor(
    connection: &rusqlite::Connection,
    user_uid: Option<&str>,
    allowed_roles: &[&str],
) -> AppResult<ActorRecord> {
    let actor = repository::find_actor(connection, user_uid.map(str::trim))?;
    if user_uid.is_none() && actor.role == "SYSTEM" {
        return Ok(actor);
    }
    if !actor.active {
        return Err(AppError::Unauthorized("Kullanıcı pasif".to_owned()));
    }
    if !allowed_roles.contains(&actor.role.as_str()) {
        return Err(AppError::Unauthorized(
            "Kullanıcının bu işlem için yetkisi yok".to_owned(),
        ));
    }
    Ok(actor)
}

fn validate_stock_delta(
    movement_type: StockMovementType,
    quantity_delta_milli: i64,
) -> AppResult<()> {
    if quantity_delta_milli == 0 || quantity_delta_milli.unsigned_abs() > MAX_QUANTITY_MILLI as u64
    {
        return Err(AppError::Validation(
            "Stok hareket miktarı sıfır olamaz ve desteklenen aralıkta olmalı".to_owned(),
        ));
    }
    if movement_type.requires_positive_delta() != (quantity_delta_milli > 0) {
        return Err(AppError::Validation(
            "Stok hareket tipi ile miktarın işareti uyumsuz".to_owned(),
        ));
    }
    Ok(())
}

fn validate_nonnegative_money(field: &str, value: i64) -> AppResult<()> {
    validate_range(field, value, 0, MAX_MONEY_CENTS)
}

fn validate_range(field: &str, value: i64, min: i64, max: i64) -> AppResult<()> {
    if !(min..=max).contains(&value) {
        return Err(AppError::Validation(format!(
            "{field} {min} ile {max} arasında olmalı"
        )));
    }
    Ok(())
}

fn normalize_barcode(value: &str) -> AppResult<String> {
    let barcode = normalize_required("Barkod", value, 128)?;
    if barcode.chars().any(char::is_control) {
        return Err(AppError::Validation(
            "Barkod kontrol karakteri içeremez".to_owned(),
        ));
    }
    Ok(barcode)
}

fn normalize_unit(value: &str) -> AppResult<String> {
    let unit = normalize_required("Birim", value, 16)?.to_uppercase();
    if !matches!(unit.as_str(), "PIECE" | "KG" | "LITER" | "PACK") {
        return Err(AppError::Validation(
            "Birim PIECE, KG, LITER veya PACK olmalı".to_owned(),
        ));
    }
    Ok(unit)
}

fn normalize_required(field: &str, value: &str, max_chars: usize) -> AppResult<String> {
    let normalized = value.trim();
    let length = normalized.chars().count();
    if length == 0 || length > max_chars {
        return Err(AppError::Validation(format!(
            "{field} 1 ile {max_chars} karakter arasında olmalı"
        )));
    }
    Ok(normalized.to_owned())
}

fn normalize_optional(field: &str, value: &str, max_chars: usize) -> AppResult<String> {
    let normalized = value.trim();
    if normalized.chars().count() > max_chars {
        return Err(AppError::Validation(format!(
            "{field} en fazla {max_chars} karakter olabilir"
        )));
    }
    Ok(normalized.to_owned())
}

fn normalize_optional_option(
    field: &str,
    value: Option<&str>,
    max_chars: usize,
) -> AppResult<Option<String>> {
    match value {
        Some(value) => {
            let normalized = normalize_optional(field, value, max_chars)?;
            Ok((!normalized.is_empty()).then_some(normalized))
        }
        None => Ok(None),
    }
}

fn inclusive_tax_cents(total_cents: i64, vat_bps: i64) -> AppResult<i64> {
    if vat_bps == 0 || total_cents == 0 {
        return Ok(0);
    }
    round_nonnegative_ratio(
        i128::from(total_cents) * i128::from(vat_bps),
        i128::from(10_000 + vat_bps),
    )
}

fn round_nonnegative_ratio(numerator: i128, denominator: i128) -> AppResult<i64> {
    if numerator < 0 || denominator <= 0 {
        return Err(AppError::Validation(
            "Negatif değerle parasal yuvarlama yapılamaz".to_owned(),
        ));
    }
    let rounded = numerator
        .checked_add(denominator / 2)
        .ok_or(AppError::NumericOverflow)?
        / denominator;
    i64::try_from(rounded).map_err(|_| AppError::NumericOverflow)
}

fn round_signed_ratio(numerator: i128, denominator: i128) -> AppResult<i64> {
    if denominator <= 0 {
        return Err(AppError::Validation(
            "Yuvarlama böleni sıfırdan büyük olmalı".to_owned(),
        ));
    }
    if numerator >= 0 {
        return round_nonnegative_ratio(numerator, denominator);
    }

    let magnitude = numerator.checked_neg().ok_or(AppError::NumericOverflow)?;
    let rounded_magnitude = magnitude
        .checked_add(denominator / 2)
        .ok_or(AppError::NumericOverflow)?
        / denominator;
    let signed = rounded_magnitude
        .checked_neg()
        .ok_or(AppError::NumericOverflow)?;
    i64::try_from(signed).map_err(|_| AppError::NumericOverflow)
}

fn checked_add(left: i64, right: i64) -> AppResult<i64> {
    left.checked_add(right).ok_or(AppError::NumericOverflow)
}

fn sha256_json<T: Serialize>(value: &T) -> AppResult<String> {
    let payload = serde_json::to_vec(value)?;
    Ok(Sha256::digest(payload)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

fn new_uid() -> String {
    Uuid::now_v7().to_string()
}

fn now_ms() -> AppResult<i64> {
    let milliseconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| AppError::InvalidSystemTime)?
        .as_millis();
    i64::try_from(milliseconds).map_err(|_| AppError::NumericOverflow)
}

fn is_constraint_violation(error: &rusqlite::Error) -> bool {
    matches!(
        error,
        rusqlite::Error::SqliteFailure(sqlite_error, _)
            if sqlite_error.code == ErrorCode::ConstraintViolation
    )
}
