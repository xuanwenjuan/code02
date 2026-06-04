use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use std::sync::Mutex;

use crate::alignment::AlignmentResult;
use crate::fasta::SequenceRecord;
use crate::mutation::MutationTrackResult;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AlignmentRecord {
    pub id: Option<i64>,
    pub query_id: String,
    pub target_id: String,
    pub score: i32,
    pub identity: f64,
    pub query_alignment: String,
    pub target_alignment: String,
    pub alignment_string: String,
    pub created_at: String,
    pub mutations_json: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SampleRecord {
    pub id: Option<i64>,
    pub name: String,
    pub sequence: String,
    pub format: String,
    pub timestamp: Option<String>,
    pub created_at: String,
}

pub struct DbState {
    pub conn: Mutex<rusqlite::Connection>,
}

pub fn init_db(app: &AppHandle) -> Result<(), String> {
    let app_dir = app.path().app_data_dir().map_err(|e| format!("获取应用数据目录失败: {}", e))?;
    std::fs::create_dir_all(&app_dir).map_err(|e| format!("创建数据目录失败: {}", e))?;
    let db_path = app_dir.join("dna_aligner.db");

    let conn = rusqlite::Connection::open(&db_path).map_err(|e| format!("打开数据库失败: {}", e))?;

    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS alignments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            query_id TEXT NOT NULL,
            target_id TEXT NOT NULL,
            score INTEGER NOT NULL,
            identity REAL NOT NULL,
            query_alignment TEXT NOT NULL,
            target_alignment TEXT NOT NULL,
            alignment_string TEXT NOT NULL,
            mutations_json TEXT,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS samples (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            sequence TEXT NOT NULL,
            format TEXT NOT NULL,
            timestamp TEXT,
            created_at TEXT NOT NULL
        );"
    ).map_err(|e| format!("创建表失败: {}", e))?;

    app.manage(DbState { conn: Mutex::new(conn) });
    Ok(())
}

#[tauri::command]
pub fn save_alignment_result(
    state: tauri::State<'_, DbState>,
    result: AlignmentResult,
    mutations: Option<MutationTrackResult>,
) -> Result<i64, String> {
    let conn = state.conn.lock().map_err(|e| format!("获取数据库锁失败: {}", e))?;
    let now = chrono::Local::now().to_rfc3339();
    let mutations_json = mutations.map(|m| serde_json::to_string(&m).unwrap_or_default());

    conn.execute(
        "INSERT INTO alignments (query_id, target_id, score, identity, query_alignment, target_alignment, alignment_string, mutations_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        rusqlite::params![result.query_id, result.target_id, result.score, result.identity, result.query_alignment, result.target_alignment, result.alignment_string, mutations_json, now],
    ).map_err(|e| format!("保存比对结果失败: {}", e))?;

    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn load_alignment_history(state: tauri::State<'_, DbState>) -> Result<Vec<AlignmentRecord>, String> {
    let conn = state.conn.lock().map_err(|e| format!("获取数据库锁失败: {}", e))?;
    let mut stmt = conn.prepare(
        "SELECT id, query_id, target_id, score, identity, query_alignment, target_alignment, alignment_string, mutations_json, created_at FROM alignments ORDER BY created_at DESC"
    ).map_err(|e| format!("查询比对历史失败: {}", e))?;

    let records = stmt.query_map([], |row| {
        Ok(AlignmentRecord {
            id: row.get(0)?,
            query_id: row.get(1)?,
            target_id: row.get(2)?,
            score: row.get(3)?,
            identity: row.get(4)?,
            query_alignment: row.get(5)?,
            target_alignment: row.get(6)?,
            alignment_string: row.get(7)?,
            mutations_json: row.get(8)?,
            created_at: row.get(9)?,
        })
    }).map_err(|e| format!("读取比对历史失败: {}", e))?
    .filter_map(|r| r.ok())
    .collect();

    Ok(records)
}

#[tauri::command]
pub fn save_sample(
    state: tauri::State<'_, DbState>,
    name: String,
    sequence: String,
    format: String,
    timestamp: Option<String>,
) -> Result<i64, String> {
    let conn = state.conn.lock().map_err(|e| format!("获取数据库锁失败: {}", e))?;
    let now = chrono::Local::now().to_rfc3339();

    conn.execute(
        "INSERT INTO samples (name, sequence, format, timestamp, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        rusqlite::params![name, sequence, format, timestamp, now],
    ).map_err(|e| format!("保存样本失败: {}", e))?;

    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn load_samples(state: tauri::State<'_, DbState>) -> Result<Vec<SampleRecord>, String> {
    let conn = state.conn.lock().map_err(|e| format!("获取数据库锁失败: {}", e))?;
    let mut stmt = conn.prepare(
        "SELECT id, name, sequence, format, timestamp, created_at FROM samples ORDER BY created_at DESC"
    ).map_err(|e| format!("查询样本失败: {}", e))?;

    let records = stmt.query_map([], |row| {
        Ok(SampleRecord {
            id: row.get(0)?,
            name: row.get(1)?,
            sequence: row.get(2)?,
            format: row.get(3)?,
            timestamp: row.get(4)?,
            created_at: row.get(5)?,
        })
    }).map_err(|e| format!("读取样本失败: {}", e))?
    .filter_map(|r| r.ok())
    .collect();

    Ok(records)
}
