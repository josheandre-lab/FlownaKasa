use std::{fs, path::PathBuf, time::Duration};

use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use sha2::{Digest, Sha256};

use crate::error::{AppError, AppResult};

const MIGRATION_0001: &str = include_str!("../migrations/0001_initial.sql");

fn sha256_hex(content: &str) -> String {
    Sha256::digest(content.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn canonical_migration_content(content: &str) -> String {
    content.replace("\r\n", "\n").replace('\r', "\n")
}

fn migration_checksums(content: &str) -> (String, Vec<String>) {
    let canonical_content = canonical_migration_content(content);
    let canonical_checksum = sha256_hex(&canonical_content);
    let crlf_checksum = sha256_hex(&canonical_content.replace('\n', "\r\n"));
    let raw_checksum = sha256_hex(content);

    let mut accepted = vec![canonical_checksum.clone()];
    for checksum in [raw_checksum, crlf_checksum] {
        if !accepted.contains(&checksum) {
            accepted.push(checksum);
        }
    }

    (canonical_checksum, accepted)
}

#[derive(Debug, Clone)]
pub struct Database {
    path: PathBuf,
}

impl Database {
    pub fn open(path: impl Into<PathBuf>) -> AppResult<Self> {
        let path = path.into();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }

        let database = Self { path };
        let mut connection = database.connect()?;
        database.migrate(&mut connection)?;
        database.verify_foreign_keys(&connection)?;
        database.verify_stock_balances(&connection)?;
        Ok(database)
    }

    pub(crate) fn connect(&self) -> AppResult<Connection> {
        let connection = Connection::open(&self.path)?;
        connection.busy_timeout(Duration::from_secs(5))?;
        connection.pragma_update(None, "foreign_keys", true)?;
        connection.pragma_update(None, "journal_mode", "WAL")?;
        connection.pragma_update(None, "synchronous", "FULL")?;
        connection.pragma_update(None, "wal_autocheckpoint", 1_000_i64)?;
        Ok(connection)
    }

    #[cfg(test)]
    pub fn path(&self) -> &std::path::Path {
        &self.path
    }

    fn migrate(&self, connection: &mut Connection) -> AppResult<()> {
        connection.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                checksum TEXT NOT NULL,
                applied_at_ms INTEGER NOT NULL
            ) STRICT;",
        )?;

        let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let (expected_checksum, accepted_checksums) = migration_checksums(MIGRATION_0001);
        let applied_checksum: Option<String> = transaction
            .query_row(
                "SELECT checksum FROM schema_migrations WHERE version = 1",
                [],
                |row| row.get(0),
            )
            .optional()?;

        match applied_checksum {
            Some(checksum) if !accepted_checksums.contains(&checksum) => {
                return Err(AppError::Conflict(
                    "Uygulanmış 0001 migration dosyasının içeriği sonradan değiştirilmiş"
                        .to_owned(),
                ));
            }
            Some(checksum) => {
                // Eski Windows derlemeleri SQL dosyasinin CRLF satir sonlarini
                // ozetlemisti. Kaydi platformdan bagimsiz LF ozetine tasiyoruz.
                if checksum != expected_checksum {
                    transaction.execute(
                        "UPDATE schema_migrations SET checksum = ?1 WHERE version = 1",
                        params![expected_checksum],
                    )?;
                }
            }
            None => {
                transaction.execute_batch(MIGRATION_0001)?;
                transaction.execute(
                    "INSERT INTO schema_migrations (
                        version, name, checksum, applied_at_ms
                     ) VALUES (
                        1, 'initial', ?1, CAST(strftime('%s', 'now') AS INTEGER) * 1000
                     )",
                    params![expected_checksum],
                )?;
            }
        }
        transaction.commit()?;
        Ok(())
    }

    fn verify_foreign_keys(&self, connection: &Connection) -> AppResult<()> {
        let mut statement = connection.prepare("PRAGMA foreign_key_check")?;
        let mut rows = statement.query([])?;
        if rows.next()?.is_some() {
            return Err(AppError::Conflict(
                "Veritabanı yabancı anahtar bütünlük kontrolünü geçemedi".to_owned(),
            ));
        }
        Ok(())
    }

    fn verify_stock_balances(&self, connection: &Connection) -> AppResult<()> {
        let inconsistent_product: Option<String> = connection
            .query_row(
                "SELECT p.uid
                 FROM products p
                 LEFT JOIN (
                    SELECT product_id, SUM(quantity_delta_milli) AS ledger_balance
                    FROM stock_movements
                    GROUP BY product_id
                 ) ledger ON ledger.product_id = p.id
                 WHERE p.stock_qty_milli <> COALESCE(ledger.ledger_balance, 0)
                 LIMIT 1",
                [],
                |row| row.get(0),
            )
            .optional()?;

        if let Some(product_uid) = inconsistent_product {
            return Err(AppError::Conflict(format!(
                "Stok defteri ile ürün bakiyesi uyuşmuyor: {product_uid}"
            )));
        }
        Ok(())
    }
}
