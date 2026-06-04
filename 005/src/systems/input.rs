use bevy::prelude::*;

use crate::resources::*;

pub fn speed_control_system(
    keyboard_input: Res<ButtonInput<KeyCode>>,
    mut sim_speed: ResMut<SimulationSpeed>,
) {
    if keyboard_input.just_pressed(KeyCode::Space) {
        sim_speed.toggle_pause();
        info!("Simulation {}", if sim_speed.is_paused { "paused" } else { "resumed" });
    }
    
    if keyboard_input.just_pressed(KeyCode::Equal) || keyboard_input.just_pressed(KeyCode::NumpadAdd) {
        sim_speed.increase();
        info!("Speed increased to {}x", sim_speed.current_multiplier);
    }
    
    if keyboard_input.just_pressed(KeyCode::Minus) || keyboard_input.just_pressed(KeyCode::NumpadSubtract) {
        sim_speed.decrease();
        info!("Speed decreased to {}x", sim_speed.current_multiplier);
    }
    
    for (i, key) in [
        KeyCode::Digit1, KeyCode::Digit2, KeyCode::Digit3, KeyCode::Digit4,
        KeyCode::Digit5, KeyCode::Digit6, KeyCode::Digit7, KeyCode::Digit8,
        KeyCode::Digit9,
    ].iter().enumerate() {
        if keyboard_input.just_pressed(*key) && i < sim_speed.available_multipliers.len() {
            sim_speed.current_index = i;
            sim_speed.current_multiplier = sim_speed.available_multipliers[i];
            info!("Speed set to {}x", sim_speed.current_multiplier);
        }
    }
}
