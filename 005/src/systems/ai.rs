use bevy::prelude::*;
use rand::Rng;
use std::collections::HashMap;

use crate::components::*;
use crate::events::*;
use crate::resources::*;

pub fn civilization_ai_system(
    mut commands: Commands,
    mut civ_query: Query<(Entity, &mut Civilization, &mut Resources, &mut Fleet, &OwnedGalaxies, &Diplomacy)>,
    mut galaxy_query: Query<(Entity, &Galaxy, &mut Owner)>,
    mut fleet_id_gen: ResMut<FleetIdGenerator>,
    speed_config: Res<FleetSpeedConfig>,
    movement_query: Query<&FleetMovement>,
    sim_time: Res<SimulationTime>,
    mut event_writer: EventWriter<HistoryEvent>,
) {
    let mut rng = rand::thread_rng();
    
    let galaxy_entity_map: HashMap<u32, Entity> = galaxy_query
        .iter()
        .map(|(entity, g, _)| (g.id, entity))
        .collect();
    
    let galaxy_positions: HashMap<u32, Vec2> = galaxy_query
        .iter()
        .map(|(_, g, _)| (g.id, g.position))
        .collect();
    
    let galaxy_owned: HashMap<u32, bool> = galaxy_query
        .iter()
        .map(|(_, g, owner)| (g.id, owner.civilization_id.is_some()))
        .collect();
    
    let civ_ids: Vec<u32> = civ_query
        .iter()
        .map(|(_, civ, _, _, _, _)| civ.id)
        .collect();
    
    let civ_info: Vec<(u32, Entity, Vec<u32>, f32, f32, f32)> = civ_query
        .iter()
        .map(|(entity, civ, _, _, owned, _)| {
            (civ.id, entity, owned.galaxies.clone(), civ.aggression, civ.expansionism, civ.trade_focus)
        })
        .collect();
    
    let civ_owned: HashMap<u32, Vec<u32>> = civ_query
        .iter()
        .map(|(_, civ, _, _, owned, _)| (civ.id, owned.galaxies.clone()))
        .collect();
    
    let civ_names: HashMap<u32, String> = civ_query
        .iter()
        .map(|(_, civ, _, _, _, _)| (civ.id, civ.name.clone()))
        .collect();
    
    let active_dispatches: HashMap<u32, u32> = movement_query
        .iter()
        .fold(HashMap::new(), |mut acc, m| {
            *acc.entry(m.owner_civ_id).or_insert(0) += m.ships;
            acc
        });

    for (entity, mut civ, mut resources, mut fleet, owned, diplomacy) in civ_query.iter_mut() {
        if !civ.is_active {
            continue;
        }
        
        civ.age += 1;
        
        let owned_count = owned.galaxies.len();
        let tech_multiplier = civ.technology_level;
        
        let population_growth = (civ.population as f64 * 0.001 * tech_multiplier as f64) as u64;
        civ.population += population_growth.max(1);
        
        civ.population = civ.population.min(1_000_000_000_000u64);
        
        let research_gain = resources.research_production * tech_multiplier as f64;
        resources.research += research_gain;
        
        if resources.research >= 1000.0 * tech_multiplier as f64 {
            resources.research = 0.0;
            civ.technology_level += 0.05;
            
            let tech_names = ["Advanced Propulsion", "Quantum Computing", "Bio-engineering", "Energy Efficiency", "Weapons Tech", "Shield Tech", "Terraforming", "AI Integration"];
            let tech_name = tech_names[rng.gen_range(0..tech_names.len())].to_string();
            
            event_writer.send(
                HistoryEvent::new(
                    sim_time.day,
                    EventType::TechnologyBreakthrough,
                    format!("{} achieved a breakthrough in {}", civ.name, tech_name),
                )
                .with_civilization(civ.id, civ.name.clone())
                .with_data(EventData::TechnologyGain {
                    tech_name,
                    level_increase: 0.05,
                }),
            );
        }
        
        let threshold = civ.civ_type.tech_threshold();
        if civ.technology_level >= threshold {
            if let Some(next_type) = civ.civ_type.next() {
                let from_type = civ.civ_type.name().to_string();
                let to_type = next_type.name().to_string();
                let tech_level = civ.technology_level;
                
                civ.civ_type = next_type;
                civ.singularities_achieved += 1;
                
                civ.technology_level += 2.0;
                civ.population = (civ.population as f64 * 1.5) as u64;
                fleet.power *= 1.5;
                
                event_writer.send(
                    HistoryEvent::new(
                        sim_time.day,
                        EventType::TechnologicalSingularity,
                        format!("{} has achieved technological singularity, ascending from {} to {}!", 
                            civ.name, from_type, to_type),
                    )
                    .with_civilization(civ.id, civ.name.clone())
                    .with_data(EventData::SingularityAscension {
                        from_type,
                        to_type,
                        tech_level,
                    }),
                );
            }
        }
        
        if rng.gen::<f32>() < civ.expansionism * 0.1 {
            let unowned_galaxies: Vec<u32> = galaxy_owned
                .iter()
                .filter(|(_, owned)| !**owned)
                .map(|(id, _)| *id)
                .collect();
            
            if !unowned_galaxies.is_empty() && resources.minerals > 200.0 {
                let target_idx = rng.gen_range(0..unowned_galaxies.len());
                let target_galaxy = unowned_galaxies[target_idx];
                
                if let Ok((_, galaxy, mut owner)) = galaxy_query.get_mut(galaxy_entity_map[&target_galaxy]) {
                    owner.civilization_id = Some(civ.id);
                    
                    resources.minerals -= 200.0;
                    resources.energy_production += 5.0;
                    resources.minerals_production += 3.0;
                    resources.food_production += 4.0;
                    
                    if let Ok((_, _, _, _, mut owned_galaxies, _)) = civ_query.get_mut(entity) {
                        owned_galaxies.galaxies.push(target_galaxy);
                    }
                    
                    event_writer.send(
                        HistoryEvent::new(
                            sim_time.day,
                            EventType::CivilizationExpanded,
                            format!("{} expanded to {}", civ.name, galaxy.name),
                        )
                        .with_civilization(civ.id, civ.name.clone())
                        .with_galaxy(target_galaxy)
                        .with_data(EventData::TerritoryGain {
                            galaxy_id: target_galaxy,
                            galaxy_name: galaxy.name.clone(),
                        }),
                    );
                }
            }
        }
        
        if rng.gen::<f32>() < 0.05 && resources.minerals > 100.0 {
            fleet.ships_in_production += (civ.aggression * 5.0) as u32;
            resources.minerals -= 100.0;
        }
        
        fleet.production_progress += 0.1;
        if fleet.production_progress >= 1.0 {
            fleet.production_progress = 0.0;
            if fleet.ships_in_production > 0 {
                let built = fleet.ships_in_production.min(5);
                fleet.ships += built;
                fleet.ships_in_production -= built;
                fleet.power = 100.0 * civ.technology_level as f64;
                
                event_writer.send(
                    HistoryEvent::new(
                        sim_time.day,
                        EventType::FleetBuilt,
                        format!("{} built {} new ships", civ.name, built),
                    )
                    .with_civilization(civ.id, civ.name.clone())
                    .with_data(EventData::Ships(built)),
                );
            }
        }
        
        if civ.population < 100_000 && owned_count <= 1 {
            if rng.gen::<f32>() < 0.01 {
                civ.is_active = false;
                
                event_writer.send(
                    HistoryEvent::new(
                        sim_time.day,
                        EventType::CivilizationDestroyed,
                        format!("{} collapsed due to low population", civ.name),
                    )
                    .with_civilization(civ.id, civ.name.clone()),
                );
            }
        }
        
        let dispatched = *active_dispatches.get(&civ.id).unwrap_or(&0);
        let available_ships = fleet.ships.saturating_sub(dispatched);
        
        if available_ships > 20 && rng.gen::<f32>() < 0.03 * civ.aggression {
            for defender_id in &civ_ids {
                if *defender_id == civ.id {
                    continue;
                }
                
                if !diplomacy.is_at_war(*defender_id) {
                    continue;
                }
                
                if let Some(defender_galaxies) = civ_owned.get(defender_id) {
                    if !defender_galaxies.is_empty() && !owned.galaxies.is_empty() {
                        let target_galaxy = defender_galaxies[rng.gen_range(0..defender_galaxies.len())];
                        let from_galaxy = owned.galaxies[rng.gen_range(0..owned.galaxies.len())];
                        
                        if let (Some(from_pos), Some(to_pos)) = (
                            galaxy_positions.get(&from_galaxy),
                            galaxy_positions.get(&target_galaxy),
                        ) {
                            let ships_to_send = (available_ships as f32 * 0.3).max(10.0) as u32;
                            
                            if ships_to_send <= available_ships {
                                let fleet_id = fleet_id_gen.next_id();
                                let speed = speed_config.base_speed_per_day * civ.technology_level;
                                
                                let movement = FleetMovement::new(
                                    fleet_id,
                                    civ.id,
                                    ships_to_send,
                                    fleet.power,
                                    fleet.morale,
                                    from_galaxy,
                                    target_galaxy,
                                    *from_pos,
                                    *to_pos,
                                    speed,
                                    true,
                                );
                                
                                commands.spawn(movement);
                                
                                event_writer.send(
                                    HistoryEvent::new(
                                        sim_time.day,
                                        EventType::FleetDispatched,
                                        format!(
                                            "{} dispatched {} ships from Galaxy #{} to Galaxy #{}",
                                            civ.name, ships_to_send, from_galaxy, target_galaxy
                                        ),
                                    )
                                    .with_civilization(civ.id, civ.name.clone())
                                    .with_target(*defender_id, civ_names.get(defender_id).cloned().unwrap_or_default())
                                    .with_galaxy(target_galaxy)
                                    .with_data(EventData::FleetMovement {
                                        fleet_id,
                                        ships: ships_to_send,
                                        from_galaxy_id: from_galaxy,
                                        to_galaxy_id: target_galaxy,
                                        travel_days: movement.total_days,
                                    }),
                                );
                                
                                break;
                            }
                        }
                    }
                }
            }
        }
    }
}
