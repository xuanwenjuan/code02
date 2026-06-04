use bevy::prelude::*;
use rand::Rng;
use std::collections::HashMap;

use crate::components::*;
use crate::events::*;
use crate::resources::*;

pub fn combat_system(
    mut commands: Commands,
    mut civ_query: Query<(Entity, &mut Civilization, &mut Resources, &mut Fleet, &mut OwnedGalaxies, &Diplomacy)>,
    mut galaxy_query: Query<(Entity, &Galaxy, &mut Owner)>,
    mut movement_query: Query<(Entity, &FleetMovement)>,
    sim_time: Res<SimulationTime>,
    mut event_writer: EventWriter<HistoryEvent>,
) {
    let mut rng = rand::thread_rng();
    
    let galaxy_entity_map: HashMap<u32, Entity> = galaxy_query
        .iter()
        .map(|(entity, g, _)| (g.id, entity))
        .collect();
    
    let civ_entity_map: HashMap<u32, Entity> = civ_query
        .iter()
        .map(|(entity, civ, _, _, _, _)| (civ.id, entity))
        .collect();
    
    let civ_name_map: HashMap<u32, String> = civ_query
        .iter()
        .map(|(_, civ, _, _, _, _)| (civ.id, civ.name.clone()))
        .collect();
    
    let civ_defense_power: HashMap<u32, (f64, u32)> = civ_query
        .iter()
        .filter(|(_, civ, _, _, _, _)| civ.is_active)
        .map(|(_, civ, _, fleet, _, _)| {
            let military_bonus = civ.civ_type.military_bonus();
            (civ.id, (fleet.total_power() * military_bonus, fleet.ships))
        })
        .collect();
    
    let civ_owned_map: HashMap<u32, Vec<u32>> = civ_query
        .iter()
        .map(|(_, civ, _, _, owned, _)| (civ.id, owned.galaxies.clone()))
        .collect();
    
    let mut arrived_fleets: Vec<(Entity, FleetMovement)> = Vec::new();
    
    for (entity, movement) in movement_query.iter_mut() {
        if movement.days_remaining == 0 {
            arrived_fleets.push((entity, movement.clone()));
        }
    }
    
    let mut fleets_to_remove: Vec<Entity> = Vec::new();
    
    for (movement_entity, movement) in &arrived_fleets {
        let attacker_id = movement.owner_civ_id;
        let target_galaxy = movement.to_galaxy_id;
        
        let defender_id = galaxy_query
            .iter()
            .find(|(_, g, _)| g.id == target_galaxy)
            .and_then(|(_, _, owner)| owner.civilization_id);
        
        let defender_id = match defender_id {
            Some(id) => id,
            None => {
                if let Ok((_, _, mut owner)) = galaxy_query.get_mut(galaxy_entity_map[&target_galaxy]) {
                    owner.civilization_id = Some(attacker_id);
                }
                
                if let Ok((_, _, _, _, mut owned, _)) = civ_query.get_mut(civ_entity_map[&attacker_id]) {
                    if !owned.galaxies.contains(&target_galaxy) {
                        owned.galaxies.push(target_galaxy);
                    }
                }
                
                fleets_to_remove.push(*movement_entity);
                continue;
            }
        };
        
        if attacker_id == defender_id {
            fleets_to_remove.push(*movement_entity);
            continue;
        }
        
        let attacker_ships = movement.ships;
        let attacker_power = movement.power * movement.ships as f64 * movement.morale as f64 
                           * civ_query.get(civ_entity_map[&attacker_id])
                               .map(|(_, civ, _, _, _, _)| civ.civ_type.military_bonus())
                               .unwrap_or(1.0);
        
        let (defender_total_power, defender_total_ships) = civ_defense_power
            .get(&defender_id)
            .copied()
            .unwrap_or((10.0, 1));
        
        let defender_ships = (defender_total_ships as f64 * 0.3) as u32;
        let defender_power = defender_total_power * 0.3;
        
        let attacker_roll = rng.gen_range(0.8..1.2);
        let defender_roll = rng.gen_range(0.8..1.2);
        
        let attacker_strength = attacker_power * attacker_roll;
        let defender_strength = defender_power * defender_roll * 1.2;
        
        let ratio = attacker_strength / (attacker_strength + defender_strength);
        
        let attacker_losses = (attacker_ships as f64 * (1.0 - ratio) * 0.4) as u32;
        let defender_losses = (defender_ships as f64 * ratio * 0.5) as u32;
        
        let attacker_wins = attacker_strength > defender_strength;
        let winner = if attacker_wins { attacker_id } else { defender_id };
        
        if let Ok((_, _, _, mut defender_fleet, _, _)) = civ_query.get_mut(civ_entity_map[&defender_id]) {
            defender_fleet.ships = defender_fleet.ships.saturating_sub(defender_losses);
            defender_fleet.morale = if !attacker_wins {
                (defender_fleet.morale * 1.03).min(1.0)
            } else {
                (defender_fleet.morale * 0.97).max(0.1)
            };
        }
        
        if let Ok((_, _, _, mut attacker_civ_fleet, _, _)) = civ_query.get_mut(civ_entity_map[&attacker_id]) {
            attacker_civ_fleet.ships = attacker_civ_fleet.ships.saturating_sub(attacker_losses);
            attacker_civ_fleet.morale = if attacker_wins {
                (attacker_civ_fleet.morale * 1.03).min(1.0)
            } else {
                (attacker_civ_fleet.morale * 0.97).max(0.1)
            };
        }
        
        let galaxy_name = galaxy_query
            .get(galaxy_entity_map[&target_galaxy])
            .map(|(_, g, _)| g.name.clone())
            .unwrap_or_else(|| format!("Galaxy #{}", target_galaxy));
        
        event_writer.send(
            HistoryEvent::new(
                sim_time.day,
                EventType::BattleFought,
                format!(
                    "Battle at {}: {} vs {} - {} won",
                    galaxy_name,
                    civ_name_map.get(&attacker_id).unwrap_or(&format!("Civ #{}", attacker_id)),
                    civ_name_map.get(&defender_id).unwrap_or(&format!("Civ #{}", defender_id)),
                    civ_name_map.get(&winner).unwrap_or(&format!("Civ #{}", winner))
                ),
            )
            .with_civilization(attacker_id, civ_name_map.get(&attacker_id).cloned().unwrap_or_default())
            .with_target(defender_id, civ_name_map.get(&defender_id).cloned().unwrap_or_default())
            .with_galaxy(target_galaxy)
            .with_data(EventData::BattleResult {
                attacker_ships,
                defender_ships,
                attacker_losses,
                defender_losses,
                winner,
            }),
        );
        
        if attacker_wins {
            if let Ok((_, _, mut owner)) = galaxy_query.get_mut(galaxy_entity_map[&target_galaxy]) {
                owner.civilization_id = Some(attacker_id);
            }
            
            if let Ok((_, _, _, _, mut attacker_owned, _)) = civ_query.get_mut(civ_entity_map[&attacker_id]) {
                if !attacker_owned.galaxies.contains(&target_galaxy) {
                    attacker_owned.galaxies.push(target_galaxy);
                }
            }
            
            if let Ok((_, _, _, _, mut defender_owned, _)) = civ_query.get_mut(civ_entity_map[&defender_id]) {
                defender_owned.galaxies.retain(|g| *g != target_galaxy);
            }
            
            event_writer.send(
                HistoryEvent::new(
                    sim_time.day,
                    EventType::TerritoryConquered,
                    format!(
                        "{} conquered {} from {}",
                        civ_name_map.get(&attacker_id).unwrap_or(&format!("Civ #{}", attacker_id)),
                        galaxy_name,
                        civ_name_map.get(&defender_id).unwrap_or(&format!("Civ #{}", defender_id))
                    ),
                )
                .with_civilization(attacker_id, civ_name_map.get(&attacker_id).cloned().unwrap_or_default())
                .with_target(defender_id, civ_name_map.get(&defender_id).cloned().unwrap_or_default())
                .with_galaxy(target_galaxy)
                .with_data(EventData::TerritoryGain {
                    galaxy_id: target_galaxy,
                    galaxy_name,
                }),
            );
            
            if let Some(owned) = civ_owned_map.get(&defender_id) {
                if owned.is_empty() {
                    if let Ok((_, mut defender_civ, _, _, _, _)) = civ_query.get_mut(civ_entity_map[&defender_id]) {
                        defender_civ.is_active = false;
                    }
                    
                    event_writer.send(
                        HistoryEvent::new(
                            sim_time.day,
                            EventType::CivilizationDestroyed,
                            format!(
                                "{} was destroyed by {}",
                                civ_name_map.get(&defender_id).unwrap_or(&format!("Civ #{}", defender_id)),
                                civ_name_map.get(&attacker_id).unwrap_or(&format!("Civ #{}", attacker_id))
                            ),
                        )
                        .with_civilization(defender_id, civ_name_map.get(&defender_id).cloned().unwrap_or_default())
                        .with_target(attacker_id, civ_name_map.get(&attacker_id).cloned().unwrap_or_default()),
                    );
                }
            }
        }
        
        fleets_to_remove.push(*movement_entity);
    }
    
    for entity in fleets_to_remove {
        commands.entity(entity).remove::<FleetMovement>();
    }
}
