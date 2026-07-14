use sha2::Digest;
use tempfile::TempDir;

use crate::{
    db::Database,
    error::AppError,
    models::{
        CompleteSaleInput, CreateProductInput, PaymentMethod, RecordStockMovementInput,
        SaleItemInput, SalePaymentInput, StockMovementType, UpdateProductPriceInput,
    },
    service::PosService,
};

fn setup() -> (TempDir, Database, PosService) {
    let directory = tempfile::tempdir().expect("temporary directory");
    let database = Database::open(directory.path().join("test.sqlite3")).expect("database");
    let service = PosService::new(database.clone());
    (directory, database, service)
}

#[test]
fn product_price_update_is_persisted_and_audited() {
    let (_directory, database, service) = setup();
    let product = service
        .create_product(product_input("8690000000099", 1_000))
        .expect("product creation");
    let updated = service
        .update_product_price(UpdateProductPriceInput {
            product_uid: product.uid.clone(),
            sale_price_cents: 2_490,
        })
        .expect("price update");
    assert_eq!(updated.sale_price_cents, 2_490);
    let connection = database.connect().expect("connection");
    let audit_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM audit_log WHERE event_type = 'PRODUCT_PRICE_UPDATED' AND entity_uid = ?1",
            [&product.uid],
            |row| row.get(0),
        )
        .expect("audit query");
    assert_eq!(audit_count, 1);
}

fn product_input(barcode: &str, initial_stock_qty_milli: i64) -> CreateProductInput {
    CreateProductInput {
        barcode: barcode.to_owned(),
        name: format!("Test ürünü {barcode}"),
        category: "Test".to_owned(),
        brand: "FlownaKasa".to_owned(),
        unit: "PIECE".to_owned(),
        purchase_price_cents: 750,
        sale_price_cents: 1_250,
        vat_bps: 2_000,
        initial_stock_qty_milli,
        critical_stock_qty_milli: 1_000,
    }
}

#[test]
fn fresh_database_has_empty_products_and_non_login_system_seed() {
    let (_directory, database, service) = setup();
    assert!(service.list_products().expect("products").is_empty());

    let connection = database.connect().expect("connection");
    let system_seed: (String, String, i64, String) = connection
        .query_row(
            "SELECT username, role, active, password_hash FROM users",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .expect("system seed");
    assert_eq!(system_seed.0, "__system__");
    assert_eq!(system_seed.1, "SYSTEM");
    assert_eq!(system_seed.2, 0);
    assert_eq!(system_seed.3, "!NO_INTERACTIVE_LOGIN!");

    let terminal: (String, i64) = connection
        .query_row("SELECT code, active FROM terminals", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .expect("terminal seed");
    assert_eq!(terminal, ("KASA-1".to_owned(), 1));
}

#[test]
fn product_creation_records_opening_balance_and_survives_reopen() {
    let (_directory, database, service) = setup();
    let product = service
        .create_product(product_input("0001234567890", 5_000))
        .expect("product creation");

    assert_eq!(product.barcode, "0001234567890");
    assert_eq!(product.stock_qty_milli, 5_000);
    let connection = database.connect().expect("connection");
    let movement_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM stock_movements
             WHERE product_id = ?1 AND movement_type = 'OPENING_BALANCE'",
            [product.id],
            |row| row.get(0),
        )
        .expect("movement count");
    assert_eq!(movement_count, 1);
    drop(connection);

    let reopened = Database::open(database.path().to_path_buf()).expect("database reopen");
    let reopened_service = PosService::new(reopened);
    assert_eq!(reopened_service.list_products().expect("products").len(), 1);
}

#[test]
fn database_reopens_after_legacy_windows_migration_checksum() {
    let (_directory, database, _service) = setup();
    let migration = include_str!("../migrations/0001_initial.sql");
    let canonical = migration.replace("\r\n", "\n").replace('\r', "\n");
    let legacy_windows = canonical.replace('\n', "\r\n");
    let legacy_checksum = sha2::Sha256::digest(legacy_windows.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();

    let connection = database.connect().expect("connection");
    connection
        .execute(
            "UPDATE schema_migrations SET checksum = ?1 WHERE version = 1",
            [&legacy_checksum],
        )
        .expect("legacy checksum setup");
    drop(connection);

    Database::open(database.path().to_path_buf()).expect("legacy database reopen");

    let connection = database.connect().expect("connection");
    let repaired_checksum: String = connection
        .query_row(
            "SELECT checksum FROM schema_migrations WHERE version = 1",
            [],
            |row| row.get(0),
        )
        .expect("repaired checksum");
    let canonical_checksum = sha2::Sha256::digest(canonical.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    assert_eq!(repaired_checksum, canonical_checksum);
}

#[test]
fn stock_movement_is_idempotent_and_negative_stock_rolls_back() {
    let (_directory, database, service) = setup();
    let product = service
        .create_product(product_input("8690000000001", 1_000))
        .expect("product creation");
    let adjustment = RecordStockMovementInput {
        product_uid: product.uid.clone(),
        movement_type: StockMovementType::AdjustmentMinus,
        quantity_delta_milli: -400,
        unit_cost_cents: None,
        note: Some("Sayım eksiği".to_owned()),
        idempotency_key: "stock-test-1".to_owned(),
    };

    let first = service
        .record_stock_movement(adjustment.clone())
        .expect("first movement");
    let repeated = service
        .record_stock_movement(adjustment)
        .expect("idempotent retry");
    assert_eq!(first.movement_uid, repeated.movement_uid);
    assert_eq!(first.stock_qty_milli, 600);

    let error = service
        .record_stock_movement(RecordStockMovementInput {
            product_uid: product.uid.clone(),
            movement_type: StockMovementType::AdjustmentMinus,
            quantity_delta_milli: -700,
            unit_cost_cents: None,
            note: None,
            idempotency_key: "stock-test-2".to_owned(),
        })
        .expect_err("negative stock must fail");
    assert!(matches!(error, AppError::Validation(_)));

    let connection = database.connect().expect("connection");
    let (stock, adjustment_count): (i64, i64) = connection
        .query_row(
            "SELECT p.stock_qty_milli,
                    (SELECT COUNT(*) FROM stock_movements sm
                     WHERE sm.product_id = p.id AND sm.movement_type = 'ADJUSTMENT_MINUS')
             FROM products p WHERE p.uid = ?1",
            [&product.uid],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("stock query");
    assert_eq!(stock, 600);
    assert_eq!(adjustment_count, 1);
}

#[test]
fn purchase_movement_updates_weighted_average_cost() {
    let (_directory, database, service) = setup();
    let product = service
        .create_product(product_input("8690000000006", 1_000))
        .expect("product creation");
    service
        .record_stock_movement(RecordStockMovementInput {
            product_uid: product.uid.clone(),
            movement_type: StockMovementType::Purchase,
            quantity_delta_milli: 1_000,
            unit_cost_cents: Some(1_250),
            note: Some("Mal alış".to_owned()),
            idempotency_key: "purchase-average-cost".to_owned(),
        })
        .expect("purchase movement");

    let connection = database.connect().expect("connection");
    let result: (i64, i64) = connection
        .query_row(
            "SELECT stock_qty_milli, purchase_price_cents FROM products WHERE uid = ?1",
            [&product.uid],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("product stock and cost");
    assert_eq!(result, (2_000, 1_000));
}

#[test]
fn sale_completion_is_atomic_and_idempotent() {
    let (_directory, database, service) = setup();
    let product = service
        .create_product(product_input("8690000000002", 5_000))
        .expect("product creation");
    let request = CompleteSaleInput {
        idempotency_key: "sale-test-1".to_owned(),
        items: vec![SaleItemInput {
            product_uid: product.uid.clone(),
            quantity_milli: 2_000,
            discount_cents: 0,
            expected_unit_price_cents: Some(1_250),
        }],
        payments: vec![SalePaymentInput {
            method: PaymentMethod::Cash,
            amount_cents: 2_500,
            received_cents: Some(3_000),
            reference: None,
        }],
        terminal_uid: None,
    };

    let first = service
        .complete_sale(request.clone())
        .expect("sale completion");
    let repeated = service.complete_sale(request).expect("idempotent retry");
    assert_eq!(first.sale_uid, repeated.sale_uid);
    assert_eq!(first.total_cents, 2_500);
    assert_eq!(first.change_cents, 500);

    let connection = database.connect().expect("connection");
    let sale_count: i64 = connection
        .query_row("SELECT COUNT(*) FROM sales", [], |row| row.get(0))
        .expect("sale count");
    let sale_movement_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM stock_movements WHERE movement_type = 'SALE'",
            [],
            |row| row.get(0),
        )
        .expect("sale movement count");
    let stock: i64 = connection
        .query_row(
            "SELECT stock_qty_milli FROM products WHERE uid = ?1",
            [&product.uid],
            |row| row.get(0),
        )
        .expect("stock");
    assert_eq!(sale_count, 1);
    assert_eq!(sale_movement_count, 1);
    assert_eq!(stock, 3_000);
}

#[test]
fn sale_can_complete_from_zero_stock_and_records_negative_ledger_balance() {
    let (_directory, database, service) = setup();
    let product = service
        .create_product(product_input("8690000000003", 0))
        .expect("product creation");
    let result = service
        .complete_sale(CompleteSaleInput {
            idempotency_key: "sale-negative-stock".to_owned(),
            items: vec![SaleItemInput {
                product_uid: product.uid.clone(),
                quantity_milli: 1_000,
                discount_cents: 0,
                expected_unit_price_cents: Some(1_250),
            }],
            payments: vec![SalePaymentInput {
                method: PaymentMethod::Card,
                amount_cents: 1_250,
                received_cents: None,
                reference: Some("OFFLINE-RECORD-ONLY".to_owned()),
            }],
            terminal_uid: None,
        })
        .expect("sale must complete with negative stock");
    assert_eq!(result.total_cents, 1_250);

    let connection = database.connect().expect("connection");
    let (status, stock, ledger_after): (String, i64, i64) = connection
        .query_row(
            "SELECT s.status, p.stock_qty_milli, sm.balance_after_milli
             FROM sales s
             JOIN sale_items si ON si.sale_id = s.id
             JOIN products p ON p.id = si.product_id
             JOIN stock_movements sm ON sm.sale_item_id = si.id
             WHERE p.uid = ?1 AND sm.movement_type = 'SALE'",
            [&product.uid],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .expect("sale and negative stock");
    assert_eq!(status, "COMPLETED");
    assert_eq!(stock, -1_000);
    assert_eq!(ledger_after, -1_000);
    drop(connection);

    let dashboard = service.get_dashboard_summary().expect("dashboard");
    assert_eq!(dashboard.critical_product_count, 1);
    assert_eq!(dashboard.total_stock_value_cents, -750);

    let replenished = service
        .record_stock_movement(RecordStockMovementInput {
            product_uid: product.uid,
            movement_type: StockMovementType::Purchase,
            quantity_delta_milli: 500,
            unit_cost_cents: Some(900),
            note: Some("Kısmi stok tamamlama".to_owned()),
            idempotency_key: "partial-replenishment".to_owned(),
        })
        .expect("positive purchase must be recordable while stock remains negative");
    assert_eq!(replenished.stock_qty_milli, -500);
}

#[test]
fn undefined_product_still_rejects_sale_without_partial_records() {
    let (_directory, database, service) = setup();
    let error = service
        .complete_sale(CompleteSaleInput {
            idempotency_key: "sale-undefined-product".to_owned(),
            items: vec![SaleItemInput {
                product_uid: "11111111-1111-7111-8111-111111111111".to_owned(),
                quantity_milli: 1_000,
                discount_cents: 0,
                expected_unit_price_cents: Some(1_250),
            }],
            payments: vec![SalePaymentInput {
                method: PaymentMethod::Cash,
                amount_cents: 1_250,
                received_cents: Some(1_250),
                reference: None,
            }],
            terminal_uid: None,
        })
        .expect_err("undefined product must fail");
    assert!(matches!(error, AppError::NotFound(_)));

    let connection = database.connect().expect("connection");
    let sale_count: i64 = connection
        .query_row("SELECT COUNT(*) FROM sales", [], |row| row.get(0))
        .expect("sale count");
    assert_eq!(sale_count, 0);
}

#[test]
fn stock_ledger_is_immutable() {
    let (_directory, database, service) = setup();
    service
        .create_product(product_input("8690000000004", 1_000))
        .expect("product creation");
    let connection = database.connect().expect("connection");
    let error = connection
        .execute("UPDATE stock_movements SET note = 'changed'", [])
        .expect_err("ledger update must fail");
    assert!(error.to_string().contains("immutable"));
}

#[test]
fn startup_detects_stock_cache_and_ledger_mismatch() {
    let (_directory, database, service) = setup();
    let product = service
        .create_product(product_input("8690000000005", 1_000))
        .expect("product creation");
    let connection = database.connect().expect("connection");
    connection
        .execute(
            "UPDATE products SET stock_qty_milli = 999 WHERE uid = ?1",
            [&product.uid],
        )
        .expect("simulate external tamper");
    drop(connection);

    let error = Database::open(database.path().to_path_buf())
        .expect_err("mismatched stock must block startup");
    assert!(matches!(error, AppError::Conflict(_)));
}
