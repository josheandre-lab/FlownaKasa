CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    uid TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL,
    username_normalized TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
    role TEXT NOT NULL CHECK (role IN ('SYSTEM', 'CASHIER', 'MANAGER', 'STOCK_CLERK')),
    password_hash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE user_permissions (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    permission TEXT NOT NULL CHECK (length(trim(permission)) > 0),
    PRIMARY KEY (user_id, permission)
) STRICT;

CREATE TABLE products (
    id INTEGER PRIMARY KEY,
    uid TEXT NOT NULL UNIQUE,
    barcode TEXT COLLATE BINARY NOT NULL UNIQUE
        CHECK (length(trim(barcode)) BETWEEN 1 AND 128),
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
    category TEXT NOT NULL DEFAULT '' CHECK (length(category) <= 100),
    brand TEXT NOT NULL DEFAULT '' CHECK (length(brand) <= 100),
    unit TEXT NOT NULL DEFAULT 'PIECE'
        CHECK (unit IN ('PIECE', 'KG', 'LITER', 'PACK')),
    purchase_price_cents INTEGER NOT NULL DEFAULT 0
        CHECK (purchase_price_cents >= 0),
    sale_price_cents INTEGER NOT NULL DEFAULT 0
        CHECK (sale_price_cents >= 0),
    vat_bps INTEGER NOT NULL DEFAULT 0 CHECK (vat_bps BETWEEN 0 AND 10000),
    stock_qty_milli INTEGER NOT NULL DEFAULT 0,
    critical_stock_qty_milli INTEGER NOT NULL DEFAULT 0
        CHECK (critical_stock_qty_milli >= 0),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    stock_version INTEGER NOT NULL DEFAULT 0 CHECK (stock_version >= 0)
) STRICT;

CREATE TABLE terminals (
    id INTEGER PRIMARY KEY,
    uid TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL UNIQUE CHECK (length(trim(code)) BETWEEN 1 AND 32),
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE document_counters (
    terminal_id INTEGER NOT NULL REFERENCES terminals(id) ON DELETE RESTRICT,
    document_type TEXT NOT NULL,
    period TEXT NOT NULL,
    next_value INTEGER NOT NULL CHECK (next_value > 0),
    PRIMARY KEY (terminal_id, document_type, period)
) STRICT;

CREATE TABLE sales (
    id INTEGER PRIMARY KEY,
    uid TEXT NOT NULL UNIQUE,
    terminal_id INTEGER NOT NULL REFERENCES terminals(id) ON DELETE RESTRICT,
    sale_no TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    request_hash TEXT NOT NULL,
    status TEXT NOT NULL
        CHECK (status IN ('PENDING', 'COMPLETED', 'VOIDED', 'PARTIALLY_REFUNDED', 'REFUNDED')),
    subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
    discount_cents INTEGER NOT NULL DEFAULT 0
        CHECK (discount_cents >= 0 AND discount_cents <= subtotal_cents),
    tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
    total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
    cashier_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    cashier_name_snapshot TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL,
    completed_at_ms INTEGER,
    UNIQUE (terminal_id, sale_no),
    CHECK (total_cents = subtotal_cents - discount_cents),
    CHECK (tax_cents <= total_cents),
    CHECK (
        (status = 'PENDING' AND completed_at_ms IS NULL)
        OR (status <> 'PENDING' AND completed_at_ms IS NOT NULL)
    )
) STRICT;

CREATE TABLE sale_items (
    id INTEGER PRIMARY KEY,
    uid TEXT NOT NULL UNIQUE,
    sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
    line_no INTEGER NOT NULL CHECK (line_no > 0),
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    barcode_snapshot TEXT NOT NULL,
    product_name_snapshot TEXT NOT NULL,
    unit_snapshot TEXT NOT NULL,
    unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
    unit_cost_cents INTEGER NOT NULL CHECK (unit_cost_cents >= 0),
    vat_bps_snapshot INTEGER NOT NULL CHECK (vat_bps_snapshot BETWEEN 0 AND 10000),
    quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
    gross_cents INTEGER NOT NULL CHECK (gross_cents >= 0),
    discount_cents INTEGER NOT NULL DEFAULT 0
        CHECK (discount_cents >= 0 AND discount_cents <= gross_cents),
    tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
    total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
    UNIQUE (sale_id, line_no),
    CHECK (total_cents = gross_cents - discount_cents),
    CHECK (tax_cents <= total_cents)
) STRICT;

CREATE TABLE sale_payments (
    id INTEGER PRIMARY KEY,
    uid TEXT NOT NULL UNIQUE,
    sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
    line_no INTEGER NOT NULL CHECK (line_no > 0),
    method TEXT NOT NULL CHECK (method IN ('CASH', 'CARD', 'ON_ACCOUNT', 'GIFT_VOUCHER')),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    received_cents INTEGER,
    change_cents INTEGER NOT NULL DEFAULT 0 CHECK (change_cents >= 0),
    reference TEXT,
    created_at_ms INTEGER NOT NULL,
    UNIQUE (sale_id, line_no),
    CHECK (
        (method = 'CASH' AND received_cents IS NOT NULL
            AND received_cents >= amount_cents
            AND change_cents = received_cents - amount_cents)
        OR (method <> 'CASH' AND received_cents IS NULL AND change_cents = 0)
    )
) STRICT;

CREATE TABLE stock_movements (
    id INTEGER PRIMARY KEY,
    uid TEXT NOT NULL UNIQUE,
    deduplication_key TEXT NOT NULL UNIQUE,
    request_hash TEXT NOT NULL,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    movement_type TEXT NOT NULL CHECK (movement_type IN (
        'OPENING_BALANCE', 'PURCHASE', 'SALE', 'CUSTOMER_RETURN',
        'SUPPLIER_RETURN', 'SALE_VOID', 'ADJUSTMENT_PLUS', 'ADJUSTMENT_MINUS'
    )),
    quantity_delta_milli INTEGER NOT NULL CHECK (quantity_delta_milli <> 0),
    balance_before_milli INTEGER NOT NULL,
    balance_after_milli INTEGER NOT NULL,
    unit_cost_cents INTEGER CHECK (unit_cost_cents IS NULL OR unit_cost_cents >= 0),
    sale_item_id INTEGER REFERENCES sale_items(id) ON DELETE RESTRICT,
    source_type TEXT NOT NULL,
    source_uid TEXT NOT NULL,
    actor_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    note TEXT,
    created_at_ms INTEGER NOT NULL,
    CHECK (balance_after_milli = balance_before_milli + quantity_delta_milli),
    CHECK (
        (movement_type IN (
            'OPENING_BALANCE', 'PURCHASE', 'CUSTOMER_RETURN',
            'SALE_VOID', 'ADJUSTMENT_PLUS'
        ) AND quantity_delta_milli > 0)
        OR
        (movement_type IN ('SALE', 'SUPPLIER_RETURN', 'ADJUSTMENT_MINUS')
            AND quantity_delta_milli < 0)
    )
) STRICT;

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL CHECK (json_valid(value_json)),
    schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version > 0),
    updated_at_ms INTEGER NOT NULL,
    updated_by_user_id INTEGER REFERENCES users(id) ON DELETE RESTRICT
) STRICT;

CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    uid TEXT NOT NULL UNIQUE,
    actor_user_id INTEGER REFERENCES users(id) ON DELETE RESTRICT,
    event_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_uid TEXT NOT NULL,
    before_json TEXT CHECK (before_json IS NULL OR json_valid(before_json)),
    after_json TEXT CHECK (after_json IS NULL OR json_valid(after_json)),
    created_at_ms INTEGER NOT NULL
) STRICT;

CREATE INDEX ix_products_active_name ON products(active, name);
CREATE INDEX ix_products_active_stock ON products(active, stock_qty_milli);
CREATE INDEX ix_sales_completed_at ON sales(completed_at_ms);
CREATE INDEX ix_sale_items_sale ON sale_items(sale_id);
CREATE INDEX ix_sale_payments_sale ON sale_payments(sale_id);
CREATE INDEX ix_stock_product_time ON stock_movements(product_id, created_at_ms);
CREATE INDEX ix_audit_time ON audit_log(created_at_ms);

CREATE UNIQUE INDEX ux_stock_sale_item_once
    ON stock_movements(sale_item_id)
    WHERE movement_type = 'SALE';

CREATE TRIGGER products_no_delete
BEFORE DELETE ON products
BEGIN
    SELECT RAISE(ABORT, 'products must be deactivated');
END;

CREATE TRIGGER users_no_delete
BEFORE DELETE ON users
BEGIN
    SELECT RAISE(ABORT, 'users must be deactivated');
END;

CREATE TRIGGER sales_no_delete
BEFORE DELETE ON sales
BEGIN
    SELECT RAISE(ABORT, 'sales are immutable');
END;

CREATE TRIGGER sales_core_no_update
BEFORE UPDATE OF
    uid, terminal_id, sale_no, idempotency_key, request_hash,
    subtotal_cents, discount_cents, tax_cents, total_cents,
    cashier_id, cashier_name_snapshot, created_at_ms
ON sales
BEGIN
    SELECT RAISE(ABORT, 'completed sale values are immutable');
END;

CREATE TRIGGER sale_items_no_update
BEFORE UPDATE ON sale_items
BEGIN
    SELECT RAISE(ABORT, 'sale items are immutable');
END;

CREATE TRIGGER sale_items_no_delete
BEFORE DELETE ON sale_items
BEGIN
    SELECT RAISE(ABORT, 'sale items are immutable');
END;

CREATE TRIGGER sale_payments_no_update
BEFORE UPDATE ON sale_payments
BEGIN
    SELECT RAISE(ABORT, 'sale payments are immutable');
END;

CREATE TRIGGER sale_payments_no_delete
BEFORE DELETE ON sale_payments
BEGIN
    SELECT RAISE(ABORT, 'sale payments are immutable');
END;

CREATE TRIGGER stock_movements_no_update
BEFORE UPDATE ON stock_movements
BEGIN
    SELECT RAISE(ABORT, 'stock movements are immutable');
END;

CREATE TRIGGER stock_movements_no_delete
BEFORE DELETE ON stock_movements
BEGIN
    SELECT RAISE(ABORT, 'stock movements are immutable');
END;

CREATE TRIGGER audit_log_no_update
BEFORE UPDATE ON audit_log
BEGIN
    SELECT RAISE(ABORT, 'audit log is immutable');
END;

CREATE TRIGGER audit_log_no_delete
BEFORE DELETE ON audit_log
BEGIN
    SELECT RAISE(ABORT, 'audit log is immutable');
END;

INSERT INTO users (
    uid, username, username_normalized, display_name, role,
    password_hash, active, created_at_ms, updated_at_ms
) VALUES (
    '00000000-0000-0000-0000-000000000001',
    '__system__', '__system__', 'Sistem', 'SYSTEM',
    '!NO_INTERACTIVE_LOGIN!', 0,
    CAST(strftime('%s', 'now') AS INTEGER) * 1000,
    CAST(strftime('%s', 'now') AS INTEGER) * 1000
);

INSERT INTO terminals (uid, code, name, active, created_at_ms)
VALUES (
    '00000000-0000-0000-0000-000000000002',
    'KASA-1', 'Ana Kasa', 1,
    CAST(strftime('%s', 'now') AS INTEGER) * 1000
);

INSERT INTO settings (key, value_json, schema_version, updated_at_ms, updated_by_user_id)
SELECT 'business', '{}', 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000, id
FROM users WHERE uid = '00000000-0000-0000-0000-000000000001';

INSERT INTO settings (key, value_json, schema_version, updated_at_ms, updated_by_user_id)
SELECT 'printer', '{}', 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000, id
FROM users WHERE uid = '00000000-0000-0000-0000-000000000001';

INSERT INTO settings (key, value_json, schema_version, updated_at_ms, updated_by_user_id)
SELECT 'backup', '{"enabled":false,"retentionDays":30,"status":"NOT_CONFIGURED"}', 1,
       CAST(strftime('%s', 'now') AS INTEGER) * 1000, id
FROM users WHERE uid = '00000000-0000-0000-0000-000000000001';
