use bevy::prelude::*;
use bevy_egui::EguiPlugin;

mod components;
mod resources;
mod events;
mod systems;
mod database;

use components::*;
use resources::*;
use events::*;
use systems::*;
use database::*;

fn main() {
    App::new()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                title: "Galaxy Civilization Sandbox".into(),
                resolution: (1280.0, 720.0).into(),
                ..default()
            }),
            ..default()
        }))
        .add_plugins(EguiPlugin)
        .init_resource::<SimulationTime>()
        .init_resource::<SimulationSpeed>()
        .init_resource::<GalaxyStats>()
        .init_resource::<FleetIdGenerator>()
        .init_resource::<FleetSpeedConfig>()
        .add_event::<HistoryEvent>()
        .add_systems(Startup, (setup_database, spawn_galaxies, setup_camera).chain())
        .add_systems(
            Update,
            (
                time_advance_system,
                civilization_ai_system,
                diplomacy_system,
                economy_system,
                fleet_movement_system,
                combat_system,
                record_events_system,
                update_stats_system,
                ui_system,
                speed_control_system,
            )
                .chain(),
        )
        .add_systems(Update, bevy::window::close_on_esc)
        .run();
}

fn setup_camera(mut commands: Commands) {
    commands.spawn(Camera2dBundle::default());
}
