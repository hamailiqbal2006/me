use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpikeReportSummary {
    pub app_version: String,
    pub platform: String,
    pub s01_note: String,
}

#[tauri::command]
fn get_phase01_runtime_info() -> SpikeReportSummary {
    SpikeReportSummary {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        platform: std::env::consts::OS.to_string(),
        s01_note: "S01 validation target ready".to_string(),
    }
}

#[cfg(all(test, feature = "spike-s01-sqlcipher"))]
mod s01_sqlcipher_tests {
    use rusqlite::Connection;
    use std::path::PathBuf;

    #[test]
    fn s01_verify_sqlcipher_encryption_and_wrong_key_rejection() {
        let mut db_path: PathBuf = std::env::temp_dir();
        db_path.push("me_s01_synthetic_test.db");
        let _ = std::fs::remove_file(&db_path);

        // 1. Create and populate synthetic encrypted database
        {
            let conn = Connection::open(&db_path).expect("open encrypted db");
            conn.pragma_update(None, "key", "me-synthetic-s01-key-256")
                .expect("apply sqlcipher key");
            conn.execute_batch(
                "CREATE TABLE synthetic_items (id INTEGER PRIMARY KEY, label TEXT NOT NULL);
                 INSERT INTO synthetic_items (label) VALUES ('kinetic-editorial-s01');",
            )
            .expect("create and insert synthetic row");
        }

        // 2. Verify raw file bytes do not expose plaintext
        let raw_bytes = std::fs::read(&db_path).expect("read raw db bytes");
        assert!(!raw_bytes.starts_with(b"SQLite format 3\0"), "SQLite header should be encrypted");
        assert!(
            !String::from_utf8_lossy(&raw_bytes).contains("kinetic-editorial-s01"),
            "Plaintext payload must not appear in raw file"
        );

        // 3. Verify opening without key fails
        {
            let conn = Connection::open(&db_path).expect("open raw handle");
            let res: Result<String, _> =
                conn.query_row("SELECT label FROM synthetic_items LIMIT 1", [], |r| r.get(0));
            assert!(res.is_err(), "Reading without key must fail");
        }

        // 4. Verify opening with wrong key fails
        {
            let conn = Connection::open(&db_path).expect("open handle for wrong key");
            conn.pragma_update(None, "key", "wrong-key-value")
                .expect("set wrong pragma key");
            let res: Result<String, _> =
                conn.query_row("SELECT label FROM synthetic_items LIMIT 1", [], |r| r.get(0));
            assert!(res.is_err(), "Reading with wrong key must fail");
        }

        // 5. Verify opening with correct key succeeds
        {
            let conn = Connection::open(&db_path).expect("open handle for correct key");
            conn.pragma_update(None, "key", "me-synthetic-s01-key-256")
                .expect("set right pragma key");
            let label: String = conn
                .query_row("SELECT label FROM synthetic_items LIMIT 1", [], |r| r.get(0))
                .expect("read synthetic row with valid key");
            assert_eq!(label, "kinetic-editorial-s01");
        }

        let _ = std::fs::remove_file(&db_path);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_phase01_runtime_info])
        .run(tauri::generate_context!())
        .expect("error while running ME. desktop application");
}
