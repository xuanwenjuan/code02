use bevy::prelude::*;
use bevy_egui::{egui, EguiContexts};

use crate::database::*;
use crate::resources::*;

pub fn ui_system(
    mut contexts: EguiContexts,
    sim_time: Res<SimulationTime>,
    sim_speed: Res<SimulationSpeed>,
    stats: Res<GalaxyStats>,
    db: Res<DatabaseConnection>,
) {
    let ctx = contexts.ctx_mut();
    
    egui::TopBottomPanel::top("top_panel").show(ctx, |ui| {
        ui.horizontal(|ui| {
            ui.heading("Galaxy Civilization Sandbox");
            ui.separator();
            ui.label(format!("Time: {}", sim_time.format()));
            ui.separator();
            ui.label(format!(
                "Speed: {}x {}",
                sim_speed.current_multiplier,
                if sim_speed.is_paused { "[PAUSED]" } else { "" }
            ));
            
            ui.separator();
            if ui.button("-").clicked() {
                // Handled by input system
            }
            ui.label(format!("{}", sim_speed.current_multiplier));
            if ui.button("+").clicked() {
                // Handled by input system
            }
            if ui.button(if sim_speed.is_paused { "▶ Resume" } else { "⏸ Pause" }).clicked() {
                // Handled by input system
            }
        });
    });
    
    egui::SidePanel::left("stats_panel")
        .default_width(250.0)
        .show(ctx, |ui| {
            ui.heading("Statistics");
            ui.separator();
            
            ui.label(format!("Total Galaxies: {}", stats.total_galaxies));
            ui.label(format!("Active Civilizations: {}", stats.active_civilizations));
            ui.label(format!("Total Population: {}", format_number(stats.total_population)));
            ui.label(format!("Total Ships: {}", format_number(stats.total_ships as u64)));
            ui.label(format!("Total Singularities: {}", stats.total_singularities));
            
            ui.separator();
            ui.heading("Fleet Movements");
            ui.separator();
            
            ui.label(format!("Fleets in Transit: {}", stats.fleets_in_transit));
            ui.label(format!("Ships in Transit: {}", format_number(stats.total_ships_in_transit as u64)));
            
            ui.separator();
            ui.heading("Civilization Types");
            ui.separator();
            
            ui.label(format!("🌍 行星文明: {}", stats.planetary_civs));
            ui.label(format!("⭐ 恒星文明: {}", stats.stellar_civs));
            ui.label(format!("🌌 星系文明: {}", stats.galactic_civs));
            ui.label(format!("🌀 超维文明: {}", stats.hyperdimensional_civs));
            
            ui.separator();
            ui.heading("Tech Thresholds");
            ui.separator();
            
            ui.label("行星 → 恒星: 5.0");
            ui.label("恒星 → 星系: 15.0");
            ui.label("星系 → 超维: 35.0");
            
            ui.separator();
            ui.heading("Speed Control");
            ui.separator();
            
            ui.label("Available speeds:");
            for (i, speed) in sim_speed.available_multipliers.iter().enumerate() {
                let is_active = i == sim_speed.current_index;
                let label = if is_active {
                    format!("▶ {}x", speed)
                } else {
                    format!("  {}x", speed)
                };
                ui.label(label);
            }
            
            ui.separator();
            ui.heading("Controls");
            ui.separator();
            
            ui.label("Space: Pause/Resume");
            ui.label("+ / =: Increase speed");
            ui.label("-: Decrease speed");
            ui.label("1-9: Set speed preset");
            ui.label("ESC: Exit");
        });
    
    egui::SidePanel::right("events_panel")
        .default_width(400.0)
        .show(ctx, |ui| {
            ui.heading("Recent Events");
            ui.separator();
            
            let recent_events = query_recent_events(&db, 50);
            
            egui::ScrollArea::vertical()
                .max_height(ui.available_height())
                .show(ui, |ui| {
                    for event in recent_events {
                        ui.label(event);
                        ui.separator();
                    }
                });
        });
    
    egui::CentralPanel::default().show(ctx, |ui| {
        ui.heading("Galaxy Overview");
        ui.separator();
        
        ui.label("The simulation is running with 10,000 galaxies and 500 initial civilizations.");
        ui.label("Watch as civilizations expand, wage war, form alliances, and trade across the galaxy.");
        ui.label("All events are recorded to galaxy_history.db for later analysis.");
        
        ui.separator();
        ui.heading("Debug Info");
        ui.separator();
        
        let active_percent = if stats.total_galaxies > 0 {
            (stats.active_civilizations as f64 / 500.0) * 100.0
        } else {
            0.0
        };
        
        ui.label(format!("Civilizations active: {:.1}%", active_percent));
        ui.label(format!("Avg population per civ: {}", format_number(
            if stats.active_civilizations > 0 {
                stats.total_population / stats.active_civilizations as u64
            } else {
                0
            }
        )));
        ui.label(format!("Avg ships per civ: {}", format_number(
            if stats.active_civilizations > 0 {
                stats.total_ships as u64 / stats.active_civilizations as u64
            } else {
                0
            }
        )));
    });
}

fn format_number(n: u64) -> String {
    if n >= 1_000_000_000_000 {
        format!("{:.2}T", n as f64 / 1_000_000_000_000.0)
    } else if n >= 1_000_000_000 {
        format!("{:.2}B", n as f64 / 1_000_000_000.0)
    } else if n >= 1_000_000 {
        format!("{:.2}M", n as f64 / 1_000_000.0)
    } else if n >= 1_000 {
        format!("{:.2}K", n as f64 / 1_000.0)
    } else {
        n.to_string()
    }
}
