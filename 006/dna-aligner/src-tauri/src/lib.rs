pub mod fasta;
pub mod alignment;
pub mod mutation;
pub mod database;
pub mod primer;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let app_handle = app.handle().clone();
            database::init_db(&app_handle)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fasta::parse_fasta,
            fasta::parse_fastq,
            alignment::smith_waterman_align,
            alignment::multi_sequence_align,
            mutation::detect_mutations,
            mutation::track_mutations_over_time,
            database::save_alignment_result,
            database::load_alignment_history,
            database::save_sample,
            database::load_samples,
            primer::design_primers,
            primer::analyze_primer,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
