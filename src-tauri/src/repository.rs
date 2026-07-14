use rusqlite::{params, Connection, OptionalExtension, Row};

use crate::{
    error::{AppError, AppResult},
    models::{
        CompleteSaleResult, PaymentMethod, ProductDto, SaleHistoryEntryDto, SaleHistoryItemDto,
        SaleHistoryPaymentDto,
    },
};

pub const SYSTEM_USER_UID: &str = "00000000-0000-0000-0000-000000000001";
pub const DEFAULT_TERMINAL_UID: &str = "00000000-0000-0000-0000-000000000002";

const PRODUCT_COLUMNS: &str = "
    id, uid, barcode, name, category, brand, unit,
    purchase_price_cents, sale_price_cents, vat_bps,
    stock_qty_milli, critical_stock_qty_milli, active,
    created_at_ms, updated_at_ms
";

#[derive(Debug, Clone)]
pub struct ActorRecord {
    pub id: i64,
    pub active: bool,
    pub role: String,
}

#[derive(Debug, Clone)]
pub struct TerminalRecord {
    pub id: i64,
    pub code: String,
}

#[derive(Debug, Clone)]
pub struct ExistingMovement {
    pub movement_uid: String,
    pub product_uid: String,
    pub request_hash: String,
    pub balance_after_milli: i64,
}

#[derive(Debug, Clone)]
pub struct ExistingSale {
    pub request_hash: String,
    pub result: CompleteSaleResult,
}

pub struct NewProduct<'a> {
    pub uid: &'a str,
    pub barcode: &'a str,
    pub name: &'a str,
    pub category: &'a str,
    pub brand: &'a str,
    pub unit: &'a str,
    pub purchase_price_cents: i64,
    pub sale_price_cents: i64,
    pub vat_bps: i64,
    pub critical_stock_qty_milli: i64,
    pub now_ms: i64,
}

pub struct NewStockMovement<'a> {
    pub uid: &'a str,
    pub deduplication_key: &'a str,
    pub request_hash: &'a str,
    pub product_id: i64,
    pub movement_type: &'a str,
    pub quantity_delta_milli: i64,
    pub balance_before_milli: i64,
    pub balance_after_milli: i64,
    pub unit_cost_cents: Option<i64>,
    pub sale_item_id: Option<i64>,
    pub source_type: &'a str,
    pub source_uid: &'a str,
    pub actor_user_id: i64,
    pub note: Option<&'a str>,
    pub now_ms: i64,
}

pub struct NewAudit<'a> {
    pub uid: &'a str,
    pub actor_user_id: Option<i64>,
    pub event_type: &'a str,
    pub entity_type: &'a str,
    pub entity_uid: &'a str,
    pub before_json: Option<&'a str>,
    pub after_json: Option<&'a str>,
    pub now_ms: i64,
}

pub fn list_products(connection: &Connection) -> AppResult<Vec<ProductDto>> {
    let sql = format!(
        "SELECT {PRODUCT_COLUMNS} FROM products ORDER BY active DESC, name COLLATE NOCASE, id"
    );
    let mut statement = connection.prepare(&sql)?;
    let products = statement
        .query_map([], map_product)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(products)
}

pub fn find_product_by_uid(connection: &Connection, product_uid: &str) -> AppResult<ProductDto> {
    let sql = format!("SELECT {PRODUCT_COLUMNS} FROM products WHERE uid = ?1");
    connection
        .query_row(&sql, params![product_uid], map_product)
        .optional()?
        .ok_or_else(|| AppError::NotFound("Ürün bulunamadı".to_owned()))
}

pub fn insert_product(connection: &Connection, product: &NewProduct<'_>) -> AppResult<i64> {
    connection.execute(
        "INSERT INTO products (
            uid, barcode, name, category, brand, unit,
            purchase_price_cents, sale_price_cents, vat_bps,
            stock_qty_milli, critical_stock_qty_milli, active,
            created_at_ms, updated_at_ms, version, stock_version
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10, 1, ?11, ?11, 1, 0)",
        params![
            product.uid,
            product.barcode,
            product.name,
            product.category,
            product.brand,
            product.unit,
            product.purchase_price_cents,
            product.sale_price_cents,
            product.vat_bps,
            product.critical_stock_qty_milli,
            product.now_ms,
        ],
    )?;
    Ok(connection.last_insert_rowid())
}

pub fn update_product_sale_price(
    connection: &Connection,
    product_uid: &str,
    sale_price_cents: i64,
    now_ms: i64,
) -> AppResult<()> {
    let changed = connection.execute(
        "UPDATE products SET sale_price_cents = ?1, updated_at_ms = ?2, version = version + 1 WHERE uid = ?3 AND active = 1",
        params![sale_price_cents, now_ms, product_uid],
    )?;
    if changed != 1 {
        return Err(AppError::NotFound("Aktif ürün bulunamadı".to_owned()));
    }
    Ok(())
}

pub fn update_stock_balance(
    connection: &Connection,
    product_id: i64,
    expected_before_milli: i64,
    balance_after_milli: i64,
    purchase_price_cents: Option<i64>,
    now_ms: i64,
) -> AppResult<()> {
    let changed = connection.execute(
        "UPDATE products
         SET stock_qty_milli = ?1,
             purchase_price_cents = COALESCE(?2, purchase_price_cents),
             updated_at_ms = ?3,
             stock_version = stock_version + 1
         WHERE id = ?4 AND stock_qty_milli = ?5",
        params![
            balance_after_milli,
            purchase_price_cents,
            now_ms,
            product_id,
            expected_before_milli
        ],
    )?;

    if changed != 1 {
        return Err(AppError::Conflict(
            "Stok başka bir işlem tarafından değiştirildi; işlem geri alındı".to_owned(),
        ));
    }
    Ok(())
}

pub fn insert_stock_movement(
    connection: &Connection,
    movement: &NewStockMovement<'_>,
) -> AppResult<()> {
    connection.execute(
        "INSERT INTO stock_movements (
            uid, deduplication_key, request_hash, product_id, movement_type,
            quantity_delta_milli, balance_before_milli, balance_after_milli,
            unit_cost_cents, sale_item_id, source_type, source_uid,
            actor_user_id, note, created_at_ms
         ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15
         )",
        params![
            movement.uid,
            movement.deduplication_key,
            movement.request_hash,
            movement.product_id,
            movement.movement_type,
            movement.quantity_delta_milli,
            movement.balance_before_milli,
            movement.balance_after_milli,
            movement.unit_cost_cents,
            movement.sale_item_id,
            movement.source_type,
            movement.source_uid,
            movement.actor_user_id,
            movement.note,
            movement.now_ms,
        ],
    )?;
    Ok(())
}

pub fn find_stock_movement_by_key(
    connection: &Connection,
    key: &str,
) -> AppResult<Option<ExistingMovement>> {
    connection
        .query_row(
            "SELECT sm.uid, p.uid, sm.request_hash, sm.balance_after_milli
             FROM stock_movements sm
             JOIN products p ON p.id = sm.product_id
             WHERE sm.deduplication_key = ?1",
            params![key],
            |row| {
                Ok(ExistingMovement {
                    movement_uid: row.get(0)?,
                    product_uid: row.get(1)?,
                    request_hash: row.get(2)?,
                    balance_after_milli: row.get(3)?,
                })
            },
        )
        .optional()
        .map_err(Into::into)
}

pub fn find_actor(connection: &Connection, user_uid: Option<&str>) -> AppResult<ActorRecord> {
    let uid = user_uid.unwrap_or(SYSTEM_USER_UID);
    connection
        .query_row(
            "SELECT id, active, role FROM users WHERE uid = ?1",
            params![uid],
            |row| {
                Ok(ActorRecord {
                    id: row.get(0)?,
                    active: row.get::<_, i64>(1)? != 0,
                    role: row.get(2)?,
                })
            },
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound("Kullanıcı bulunamadı".to_owned()))
}

pub fn find_terminal(
    connection: &Connection,
    terminal_uid: Option<&str>,
) -> AppResult<TerminalRecord> {
    let uid = terminal_uid.unwrap_or(DEFAULT_TERMINAL_UID);
    connection
        .query_row(
            "SELECT id, code FROM terminals WHERE uid = ?1 AND active = 1",
            params![uid],
            |row| {
                Ok(TerminalRecord {
                    id: row.get(0)?,
                    code: row.get(1)?,
                })
            },
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound("Aktif kasa terminali bulunamadı".to_owned()))
}

pub fn insert_audit(connection: &Connection, audit: &NewAudit<'_>) -> AppResult<()> {
    connection.execute(
        "INSERT INTO audit_log (
            uid, actor_user_id, event_type, entity_type, entity_uid,
            before_json, after_json, created_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            audit.uid,
            audit.actor_user_id,
            audit.event_type,
            audit.entity_type,
            audit.entity_uid,
            audit.before_json,
            audit.after_json,
            audit.now_ms,
        ],
    )?;
    Ok(())
}

pub fn product_dashboard_counts(connection: &Connection) -> AppResult<(i64, i64)> {
    connection
        .query_row(
            "SELECT COUNT(*),
                    COALESCE(SUM(CASE WHEN stock_qty_milli <= critical_stock_qty_milli
                                      THEN 1 ELSE 0 END), 0)
             FROM products WHERE active = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(Into::into)
}

pub fn stock_value_components(connection: &Connection) -> AppResult<Vec<(i64, i64)>> {
    let mut statement = connection.prepare(
        "SELECT stock_qty_milli, purchase_price_cents
         FROM products WHERE active = 1",
    )?;
    let values = statement
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(values)
}

pub fn today_sales(connection: &Connection) -> AppResult<(i64, i64)> {
    connection
        .query_row(
            "SELECT COALESCE(SUM(total_cents), 0), COUNT(*)
             FROM sales
             WHERE status = 'COMPLETED'
               AND date(completed_at_ms / 1000, 'unixepoch', 'localtime') =
                   date('now', 'localtime')",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(Into::into)
}

pub fn list_sales(connection: &Connection) -> AppResult<Vec<SaleHistoryEntryDto>> {
    let mut statement = connection.prepare(
        "SELECT id, uid, sale_no, completed_at_ms, cashier_name_snapshot, total_cents
         FROM sales WHERE status = 'COMPLETED'
         ORDER BY completed_at_ms DESC, id DESC LIMIT 500",
    )?;
    let headers = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, i64>(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut sales = Vec::with_capacity(headers.len());
    for (id, sale_uid, sale_no, completed_at_ms, cashier_name, total_cents) in headers {
        let mut item_statement = connection.prepare(
            "SELECT product_name_snapshot, barcode_snapshot, quantity_milli,
                    unit_snapshot, unit_price_cents, total_cents
             FROM sale_items WHERE sale_id = ?1 ORDER BY line_no",
        )?;
        let items = item_statement
            .query_map(params![id], |row| {
                Ok(SaleHistoryItemDto {
                    product_name: row.get(0)?,
                    barcode: row.get(1)?,
                    quantity_milli: row.get(2)?,
                    unit: row.get(3)?,
                    unit_price_cents: row.get(4)?,
                    total_cents: row.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut payment_statement = connection.prepare(
            "SELECT method, amount_cents FROM sale_payments WHERE sale_id = ?1 ORDER BY line_no",
        )?;
        let payments = payment_statement
            .query_map(params![id], |row| {
                let method: String = row.get(0)?;
                let method = match method.as_str() {
                    "CASH" => PaymentMethod::Cash,
                    "CARD" => PaymentMethod::Card,
                    "ON_ACCOUNT" => PaymentMethod::OnAccount,
                    _ => PaymentMethod::GiftVoucher,
                };
                Ok(SaleHistoryPaymentDto {
                    method,
                    amount_cents: row.get(1)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        sales.push(SaleHistoryEntryDto {
            sale_uid,
            sale_no,
            completed_at_ms,
            cashier_name,
            total_cents,
            items,
            payments,
        });
    }
    Ok(sales)
}

pub fn find_sale_by_idempotency_key(
    connection: &Connection,
    key: &str,
) -> AppResult<Option<ExistingSale>> {
    connection
        .query_row(
            "SELECT s.request_hash, s.uid, s.sale_no, s.total_cents,
                    COALESCE(SUM(sp.change_cents), 0)
             FROM sales s
             LEFT JOIN sale_payments sp ON sp.sale_id = s.id
             WHERE s.idempotency_key = ?1
             GROUP BY s.id",
            params![key],
            |row| {
                Ok(ExistingSale {
                    request_hash: row.get(0)?,
                    result: CompleteSaleResult {
                        sale_uid: row.get(1)?,
                        sale_no: row.get(2)?,
                        total_cents: row.get(3)?,
                        change_cents: row.get(4)?,
                    },
                })
            },
        )
        .optional()
        .map_err(Into::into)
}

pub fn allocate_sale_number(
    connection: &Connection,
    terminal: &TerminalRecord,
) -> AppResult<String> {
    let period: String =
        connection.query_row("SELECT strftime('%Y%m%d', 'now', 'localtime')", [], |row| {
            row.get(0)
        })?;

    let sequence: i64 = connection.query_row(
        "INSERT INTO document_counters (
            terminal_id, document_type, period, next_value
         ) VALUES (?1, 'SALE', ?2, 2)
         ON CONFLICT (terminal_id, document_type, period)
         DO UPDATE SET next_value = next_value + 1
         RETURNING next_value - 1",
        params![terminal.id, period],
        |row| row.get(0),
    )?;

    Ok(format!("{}-{}-{sequence:06}", terminal.code, period))
}

fn map_product(row: &Row<'_>) -> rusqlite::Result<ProductDto> {
    Ok(ProductDto {
        id: row.get(0)?,
        uid: row.get(1)?,
        barcode: row.get(2)?,
        name: row.get(3)?,
        category: row.get(4)?,
        brand: row.get(5)?,
        unit: row.get(6)?,
        purchase_price_cents: row.get(7)?,
        sale_price_cents: row.get(8)?,
        vat_bps: row.get(9)?,
        stock_qty_milli: row.get(10)?,
        critical_stock_qty_milli: row.get(11)?,
        active: row.get::<_, i64>(12)? != 0,
        created_at_ms: row.get(13)?,
        updated_at_ms: row.get(14)?,
    })
}
