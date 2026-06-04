use bevy::prelude::*;
use rand::Rng;

use crate::components::*;
use crate::events::*;
use crate::resources::*;

pub fn economy_system(
    mut civ_query: Query<(&Civilization, &mut Resources, &Fleet, &OwnedGalaxies, &Diplomacy)>,
    sim_time: EventWriter<HistoryEvent>,
) {
    let mut rng = rand::thread_rng();
    
    let civ_list: Vec<(u32, f32, f64, f64, Vec<u32>) = civ_query
        .iter()
        .map(|(civ, res, fleet, owned, dip)| {
            (civ.id, civ.trade_focus, res.energy, res.minerals, owned.galaxies.clone())
        })
        .collect();
    
    for (mut civ, mut resources, mut fleet, owned, diplomacy) in civ_query.iter_mut() {
        if !civ.is_active {
            continue;
        }
        
        let galaxy_count = owned.galaxies.len() as f64;
        let tech = civ.technology_level as f64;
        let type_bonus = civ.civ_type.production_bonus();
        
        resources.energy += resources.energy_production * galaxy_count * tech * type_bonus;
        resources.minerals += resources.minerals_production * galaxy_count * tech * type_bonus;
        resources.food += resources.food_production * galaxy_count * tech * type_bonus;
        resources.research += resources.research_production * tech * type_bonus;
        
        let food_consumption = civ.population as f64 * 0.0001;
        resources.food -= food_consumption;
        
        let energy_consumption = fleet.ships as f64 * 0.5;
        resources.energy -= energy_consumption;
        
        if resources.food < 0.0 {
            resources.food = 0.0;
            let starvation_loss = (civ.population as f64 * 0.01) as u64;
            civ.population = civ.population.saturating_sub(starvation_loss);
            
            if rng.gen::<f32>() < 0.1 {
                event_writer.send(
                    HistoryEvent::new(
                        sim_time.day,
                        EventType::ResourceShortage,
                        format!("{} is experiencing food shortages", civ.name),
                    )
                    .with_civilization(civ.id, civ.name.clone())
                    .with_data(EventData::Resources {
                        energy: resources.energy,
                        minerals: resources.minerals,
                        food: resources.food,
                    }),
                );
            }
        }
        
        if resources.energy < 0.0 {
            resources.energy = 0.0;
            fleet.morale = (fleet.morale * 0.99).max(0.3);
        }
        
        if civ.trade_focus > 0.5 {
            for (other_id, treaty) in &diplomacy.treaties {
                if *treaty == TreatyType::TradeAgreement {
                    if rng.gen::<f32>() < 0.05 {
                        let trade_value = 10.0 * civ.trade_focus as f64;
                        resources.energy += trade_value;
                        resources.minerals += trade_value * 0.5;
                        
                        if rng.gen::<f32>() < 0.1 {
                            event_writer.send(
                                HistoryEvent::new(
                                    sim_time.day,
                                    EventType::TradeCompleted,
                                    format!("{} completed a trade route", civ.name),
                                )
                                .with_civilization(civ.id, civ.name.clone()),
                            );
                        }
                    }
                }
            }
        }
        
        if resources.energy > 10000.0 && rng.gen::<f32>() < 0.01 {
            event_writer.send(
                HistoryEvent::new(
                    sim_time.day,
                    EventType::ResourceSurplus,
                    format!("{} has a significant energy surplus", civ.name),
                )
                .with_civilization(civ.id, civ.name.clone())
                .with_data(EventData::Resources {
                    energy: resources.energy,
                    minerals: resources.minerals,
                    food: resources.food,
                }),
            );
        }
    }
}
