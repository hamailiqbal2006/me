use rusqlite::Connection;
use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::vault_key::SealedHexKey;

pub(crate) struct Migration {
    pub(crate) version: i64,
    pub(crate) name: &'static str,
    pub(crate) sql: &'static str,
}

pub(crate) const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "0001_learning_foundation",
        sql: include_str!("../migrations/0001_learning_foundation.sql"),
    },
    Migration {
        version: 2,
        name: "0002_learning_integrity_and_repair",
        sql: include_str!("../migrations/0002_learning_integrity_and_repair.sql"),
    },
    Migration {
        version: 3,
        name: "0003_adaptive_sessions_and_assessments",
        sql: include_str!("../migrations/0003_adaptive_sessions_and_assessments.sql"),
    },
    Migration {
        version: 4,
        name: "0004_phase0313_stabilization",
        sql: include_str!("../migrations/0004_phase0313_stabilization.sql"),
    },
    Migration {
        version: 5,
        name: "0005_intelligence_revision",
        sql: include_str!("../migrations/0005_intelligence_revision.sql"),
    },
    Migration {
        version: 6,
        name: "0006_links_library",
        sql: include_str!("../migrations/0006_links_library.sql"),
    },
    Migration {
        version: 7,
        name: "0007_links_manual_order",
        sql: include_str!("../migrations/0007_links_manual_order.sql"),
    },
    Migration {
        version: 8,
        name: "0008_personal_plan",
        sql: include_str!("../migrations/0008_personal_plan.sql"),
    },
    Migration {
        version: 9,
        name: "0009_plan_time_tracking",
        sql: include_str!("../migrations/0009_plan_time_tracking.sql"),
    },
    Migration {
        version: 10,
        name: "0010_coursera_companion",
        sql: include_str!("../migrations/0010_coursera_companion.sql"),
    },
    Migration {
        version: 11,
        name: "0011_coursera_entry_url",
        sql: include_str!("../migrations/0011_coursera_entry_url.sql"),
    },
    Migration {
        version: 12,
        name: "0012_coursera_v2_lifecycle",
        sql: include_str!("../migrations/0012_coursera_v2_lifecycle.sql"),
    },
    Migration {
        version: 13,
        name: "0013_coursera_v3_timer_and_prefs",
        sql: include_str!("../migrations/0013_coursera_v3_timer_and_prefs.sql"),
    },
    Migration {
        version: 14,
        name: "0014_coursera_v4_access_and_providers",
        sql: include_str!("../migrations/0014_coursera_v4_access_and_providers.sql"),
    },
    Migration {
        version: 15,
        name: "0015_coursera_daily_goals",
        sql: include_str!("../migrations/0015_coursera_daily_goals.sql"),
    },
    Migration {
        version: 16,
        name: "0016_coursera_activity",
        sql: include_str!("../migrations/0016_coursera_activity.sql"),
    },
    Migration {
        version: 17,
        name: "0017_coursera_manual_report",
        sql: include_str!("../migrations/0017_coursera_manual_report.sql"),
    },
];

fn epoch_utc_iso_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("epoch-{secs}")
}

/// Opens the SQLCipher database with the DPAPI-unsealed 256-bit DEK, verifies SQLCipher codec
/// availability (fail-closed if cipher_version is missing), and executes atomic forward-only
/// migrations with pre-migration encrypted backup copies.
pub fn open_and_migrate(db_path: &Path, key: &SealedHexKey) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating DB parent directory: {e}"))?;
    }

    let existed_before_open = db_path.exists();
    let conn = Connection::open(db_path).map_err(|e| format!("Failed opening SQLCipher database: {e}"))?;

    let pragma_key = format!("PRAGMA key = \"{}\";", key.as_sqlcipher_pragma_hex());
    conn.execute_batch(&pragma_key)
        .map_err(|e| format!("Failed applying SQLCipher key: {e}"))?;

    let cipher_version: String = conn
        .query_row("PRAGMA cipher_version;", [], |row| row.get(0))
        .map_err(|e| format!("SQLCipher cipher verification failed (refusing plaintext fallback): {e}"))?;
    if cipher_version.trim().is_empty() {
        return Err("SQLCipher cipher_version returned empty; refusing unencrypted storage.".to_string());
    }

    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;
         PRAGMA synchronous = FULL;",
    )
    .map_err(|e| format!("Failed verifying database key or pragmas (wrong key or corrupt DB): {e}"))?;

    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at_utc TEXT NOT NULL
        );",
    )
    .map_err(|e| format!("Failed ensuring schema_migrations table: {e}"))?;

    let current_version: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migrations;",
            [],
            |r| r.get(0),
        )
        .map_err(|e| format!("Failed querying schema version: {e}"))?;

    let pending: Vec<&Migration> = MIGRATIONS
        .iter()
        .filter(|m| m.version > current_version)
        .collect();

    if !pending.is_empty() && existed_before_open {
        let backup_dir = db_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join("backups");
        fs::create_dir_all(&backup_dir).map_err(|e| format!("Failed creating backup directory: {e}"))?;
        let secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let backup_file = backup_dir.join(format!("pre_v{}_{secs}.db.bak", pending[0].version));
        fs::copy(db_path, &backup_file)
            .map_err(|e| format!("Failed backing up encrypted DB before migration: {e}"))?;
    }

    if !pending.is_empty() {
        conn.execute_batch("PRAGMA foreign_keys = OFF;")
            .map_err(|e| format!("Failed toggling foreign_keys before migration: {e}"))?;
    }

    for mig in pending {
        let tx = conn
            .unchecked_transaction()
            .map_err(|e| format!("Failed starting migration v{} transaction: {e}", mig.version))?;
        tx.execute_batch(mig.sql)
            .map_err(|e| format!("Migration {} failed: {e}", mig.name))?;
        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at_utc) VALUES (?1, ?2, ?3);",
            rusqlite::params![mig.version, mig.name, epoch_utc_iso_now()],
        )
        .map_err(|e| format!("Recording migration {} failed: {e}", mig.name))?;
        tx.commit()
            .map_err(|e| format!("Committing migration {} failed: {e}", mig.name))?;
    }

    conn.execute_batch("PRAGMA foreign_keys = ON;")
        .map_err(|e| format!("Failed re-enabling foreign_keys post-migration: {e}"))?;
    let fk_violations: Vec<String> = conn
        .prepare("PRAGMA foreign_key_check;")
        .and_then(|mut stmt| {
            stmt.query_map([], |r| r.get::<_, String>(0))
                .and_then(|rows| rows.collect())
        })
        .map_err(|e| format!("Foreign key integrity check failed after migration: {e}"))?;
    if !fk_violations.is_empty() {
        return Err(format!(
            "Foreign key check reported violations after migration: {}",
            fk_violations.join(", ")
        ));
    }

    Ok(conn)
}
