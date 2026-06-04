use bevy::prelude::*;
use rusqlite::{params, Connection};
use std::sync::Mutex;

use crate::events::HistoryEvent;

#[derive(Resource)]
pub struct DatabaseConnection {
    pub connection: Mutex<Connection>,
}

pub fn setup_database(mut commands: Commands) {
    let conn = Connection::open("galaxy_history.db").expect("Failed to open database");
    
    conn.execute(
        "CREATE TABLE IF NOT EXISTS history_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp INTEGER NOT NULL,
            event_type TEXT NOT NULL,
            civilization_id INTEGER,
            civilization_name TEXT,
            target_id INTEGER,
            target_name TEXT,
            galaxy_id INTEGER,
            description TEXT NOT NULL,
            data_json TEXT
        )",
        [],
    ).expect("Failed to create history_events table");

    conn.execute(
        "CREATE TABLE IF NOT EXISTS civilization_stats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp INTEGER NOT NULL,
            civilization_id INTEGER NOT NULL,
            civilization_name TEXT NOT NULL,
            civilization_type TEXT,
            singularities INTEGER,
            population INTEGER,
            ships INTEGER,
            galaxies INTEGER,
            technology_level REAL
        )",
        [],
    ).expect("Failed to create civilization_stats table");

    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_events_timestamp ON history_events(timestamp)",
        [],
    ).expect("Failed to create index");

    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_events_civ ON history_events(civilization_id)",
        [],
    ).expect("Failed to create index");

    commands.insert_resource(DatabaseConnection {
        connection: Mutex::new(conn),
    });

    info!("Database initialized at galaxy_history.db");
}

pub fn record_event_to_db(db: &DatabaseConnection, event: &HistoryEvent) {
    let conn = db.connection.lock().expect("Failed to lock database");
    
    let event_type_str = format!("{:?}", event.event_type);
    let data_json = serde_json::to_string(&event.data).unwrap_or_default();

    conn.execute(
        "INSERT INTO history_events (
            timestamp, event_type, civilization_id, civilization_name,
            target_id, target_name, galaxy_id, description, data_json
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            event.timestamp as i64,
            event_type_str,
            event.civilization_id.map(|v| v as i64),
            event.civilization_name,
            event.target_id.map(|v| v as i64),
            event.target_name,
            event.galaxy_id.map(|v| v as i64),
            event.description,
            data_json,
        ],
    ).expect("Failed to insert event");
}

pub fn record_civilization_stats(
    db: &DatabaseConnection,
    timestamp: u64,
    civ_id: u32,
    civ_name: &str,
    civ_type: &str,
    singularities: u32,
    population: u64,
    ships: u32,
    galaxies: usize,
    tech_level: f32,
) {
    let conn = db.connection.lock().expect("Failed to lock database");

    conn.execute(
        "INSERT INTO civilization_stats (
            timestamp, civilization_id, civilization_name,
            civilization_type, singularities,
            population, ships, galaxies, technology_level
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            timestamp as i64,
            civ_id as i64,
            civ_name,
            civ_type,
            singularities as i64,
            population as i64,
            ships as i64,
            galaxies as i64,
            tech_level as f64,
        ],
    ).expect("Failed to insert stats");
}

pub fn query_recent_events(db: &DatabaseConnection, limit: i64) -> Vec<String> {
    let conn = db.connection.lock().expect("Failed to lock database");
    
    let mut stmt = conn.prepare(
        "SELECT timestamp, event_type, description FROM history_events ORDER BY id DESC LIMIT ?1"
    ).expect("Failed to prepare statement");

    let rows = stmt.query_map(params![limit], |row| {
        let timestamp: i64 = row.get(0)?;
        let event_type: String = row.get(1)?;
        let description: String = row.get(2)?;
        let year = timestamp / 365;
        let day = (timestamp % 365) + 1;
        Ok(format!("[Y{} D{}] {}: {}", year, day, event_type, description))
    }).expect("Failed to query");

    rows.filter_map(|r| r.ok()).collect()
}
