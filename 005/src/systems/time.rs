use bevy::prelude::*;

use crate::resources::*;

pub fn time_advance_system(
    mut sim_time: ResMut<SimulationTime>,
    sim_speed: Res<SimulationSpeed>,
    time: Res<Time>,
) {
    if sim_speed.is_paused {
        return;
    }
    
    let delta_seconds = time.delta_seconds();
    let days_to_advance = (delta_seconds * sim_speed.current_multiplier as f32) as u64;
    
    if days_to_advance > 0 {
        sim_time.advance_days(days_to_advance);
    }
}
