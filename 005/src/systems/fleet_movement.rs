use bevy::prelude::*;
use std::collections::HashMap;

use crate::components::*;
use crate::events::*;
use crate::resources::*;

pub fn fleet_movement_system(
    mut commands: Commands,
    mut movement_query: Query<(Entity, &mut FleetMovement)>,
    galaxy_query: Query<(Entity, &Galaxy)>,
    civ_query: Query<&Civilization>,
    sim_time: Res<SimulationTime>,
    sim_speed: Res<SimulationSpeed>,
    mut event_writer: EventWriter<HistoryEvent>,
) {
    if sim_speed.is_paused {
        return;
    }

    let galaxy_positions: HashMap<u32, Vec2> = galaxy_query
        .iter()
        .map(|(_, g)| (g.id, g.position))
        .collect();

    let civ_names: HashMap<u32, String> = civ_query
        .iter()
        .map(|civ| (civ.id, civ.name.clone()))
        .collect();

    let mut arrived_fleets: Vec<(Entity, FleetMovement)> = Vec::new();
    let mut fleets_to_remove: Vec<Entity> = Vec::new();

    for (entity, mut movement) in movement_query.iter_mut() {
        if movement.days_remaining == 0 {
            arrived_fleets.push((entity, movement.clone()));
            continue;
        }

        let delta_days = if sim_speed.current_multiplier > 1000 {
            let sub_steps = (sim_speed.current_multiplier / 1000).max(1);
            let days_per_step = (sim_speed.current_multiplier / sub_steps) as u64;
            let mut arrived = false;
            
            for _ in 0..sub_steps {
                if movement.advance_days(days_per_step) {
                    arrived = true;
                    break;
                }
            }
            
            if arrived {
                arrived_fleets.push((entity, movement.clone()));
            }
            continue;
        } else {
            sim_speed.current_multiplier as u64
        };

        if movement.advance_days(delta_days) {
            arrived_fleets.push((entity, movement.clone()));
        }
    }

    for (entity, movement) in &arrived_fleets {
        let from_name = galaxy_positions
            .get(&movement.from_galaxy_id)
            .map(|_| format!("Galaxy #{}", movement.from_galaxy_id))
            .unwrap_or_else(|| format!("Galaxy #{}", movement.from_galaxy_id));

        let to_name = galaxy_positions
            .get(&movement.to_galaxy_id)
            .map(|_| format!("Galaxy #{}", movement.to_galaxy_id))
            .unwrap_or_else(|| format!("Galaxy #{}", movement.to_galaxy_id));

        let civ_name = civ_names
            .get(&movement.owner_civ_id)
            .cloned()
            .unwrap_or_else(|| format!("Civilization #{}", movement.owner_civ_id));

        event_writer.send(
            HistoryEvent::new(
                sim_time.day,
                EventType::FleetArrived,
                format!(
                    "Fleet #{} from {} arrived at {} ({} ships)",
                    movement.fleet_id, from_name, to_name, movement.ships
                ),
            )
            .with_civilization(movement.owner_civ_id, civ_name)
            .with_galaxy(movement.to_galaxy_id)
            .with_data(EventData::FleetMovement {
                fleet_id: movement.fleet_id,
                ships: movement.ships,
                from_galaxy_id: movement.from_galaxy_id,
                to_galaxy_id: movement.to_galaxy_id,
                travel_days: movement.total_days,
            }),
        );

        fleets_to_remove.push(*entity);
    }

    for entity in fleets_to_remove {
        commands.entity(entity).remove::<FleetMovement>();
    }
}

pub fn get_galaxy_position(
    galaxy_query: &Query<(Entity, &Galaxy)>,
    galaxy_id: u32,
) -> Option<Vec2> {
    galaxy_query
        .iter()
        .find(|(_, g)| g.id == galaxy_id)
        .map(|(_, g)| g.position)
}

pub fn calculate_travel_days(
    from_pos: Vec2,
    to_pos: Vec2,
    speed_per_day: f32,
) -> u32 {
    let dx = to_pos.x - from_pos.x;
    let dy = to_pos.y - from_pos.y;
    let distance = (dx * dx + dy * dy).sqrt();
    (distance / speed_per_day).ceil().max(1.0) as u32
}
