use bevy::prelude::*;
use rand::Rng;
use std::collections::HashMap;

use crate::components::*;
use crate::events::*;
use crate::resources::*;

pub fn diplomacy_system(
    mut civ_query: Query<(Entity, &Civilization, &mut Diplomacy, &OwnedGalaxies)>,
    sim_time: Res<SimulationTime>,
    mut event_writer: EventWriter<HistoryEvent>,
) {
    let mut rng = rand::thread_rng();
    
    let civ_list: Vec<(u32, Entity, String, f32, f32)> = civ_query
        .iter()
        .map(|(entity, civ, _, _)| (civ.id, entity, civ.name.clone(), civ.aggression, civ.expansionism))
        .collect();
    
    let civ_owned: HashMap<u32, usize> = civ_query
        .iter()
        .map(|(_, civ, _, owned)| (civ.id, owned.galaxies.len()))
        .collect();
    
    let civ_diplomacy: HashMap<u32, Diplomacy> = civ_query
        .iter()
        .map(|(_, civ, dip, _)| (civ.id, dip.clone()))
        .collect();
    
    let civ_entity_map: HashMap<u32, Entity> = civ_query
        .iter()
        .map(|(entity, civ, _, _)| (civ.id, entity))
        .collect();
    
    let mut diplomacy_changes: Vec<(u32, u32, TreatyType, f32)> = Vec::new();
    let mut relation_changes: Vec<(u32, u32, f32)> = Vec::new();
    
    for i in 0..civ_list.len() {
        let (civ1_id, _, civ1_name, agg1, _) = &civ_list[i];
        let size1 = civ_owned[civ1_id];
        let diplomacy1 = &civ_diplomacy[civ1_id];
        
        for j in (i + 1)..civ_list.len() {
            let (civ2_id, _, civ2_name, _, _) = &civ_list[j];
            let size2 = civ_owned[civ2_id];
            
            let current_relation = diplomacy1.get_relation(*civ2_id);
            let is_at_war = diplomacy1.is_at_war(*civ2_id);
            let is_allied = diplomacy1.is_allied(*civ2_id);
            
            let size_diff = (size1 as i32 - size2 as i32).abs();
            let contact_chance = 0.001 + 0.01 * (1.0 - size_diff as f32 / 100.0).max(0.0);
            
            if rng.gen::<f32>() < contact_chance {
                let relation_change = rng.gen_range(-0.1..0.1);
                relation_changes.push((*civ1_id, *civ2_id, relation_change));
                
                let new_relation = (current_relation + relation_change).clamp(-1.0, 1.0);
                
                if !is_at_war && !is_allied {
                    if new_relation < -0.7 && agg1 > &0.6 && rng.gen::<f32>() < 0.3 {
                        diplomacy_changes.push((*civ1_id, *civ2_id, TreatyType::War, new_relation));
                        
                        event_writer.send(
                            HistoryEvent::new(
                                sim_time.day,
                                EventType::WarDeclared,
                                format!("{} declared war on {}", civ1_name, civ2_name),
                            )
                            .with_civilization(*civ1_id, civ1_name.clone())
                            .with_target(*civ2_id, civ2_name.clone()),
                        );
                    } else if new_relation > 0.7 && rng.gen::<f32>() < 0.1 {
                        diplomacy_changes.push((*civ1_id, *civ2_id, TreatyType::Alliance, new_relation));
                        
                        event_writer.send(
                            HistoryEvent::new(
                                sim_time.day,
                                EventType::AllianceFormed,
                                format!("{} and {} formed an alliance", civ1_name, civ2_name),
                            )
                            .with_civilization(*civ1_id, civ1_name.clone())
                            .with_target(*civ2_id, civ2_name.clone()),
                        );
                    } else if new_relation > 0.3 && rng.gen::<f32>() < 0.2 {
                        diplomacy_changes.push((*civ1_id, *civ2_id, TreatyType::TradeAgreement, new_relation));
                        
                        event_writer.send(
                            HistoryEvent::new(
                                sim_time.day,
                                EventType::TradeAgreementSigned,
                                format!("{} and {} signed a trade agreement", civ1_name, civ2_name),
                            )
                            .with_civilization(*civ1_id, civ1_name.clone())
                            .with_target(*civ2_id, civ2_name.clone()),
                        );
                    }
                }
                
                if is_at_war && new_relation > -0.3 && rng.gen::<f32>() < 0.05 {
                    diplomacy_changes.push((*civ1_id, *civ2_id, TreatyType::None, new_relation));
                    
                    event_writer.send(
                        HistoryEvent::new(
                            sim_time.day,
                            EventType::WarEnded,
                            format!("Peace treaty signed between {} and {}", civ1_name, civ2_name),
                        )
                        .with_civilization(*civ1_id, civ1_name.clone())
                        .with_target(*civ2_id, civ2_name.clone()),
                    );
                }
            }
        }
    }
    
    for (civ1_id, civ2_id, treaty, relation) in diplomacy_changes {
        if let Ok((_, _, mut diplomacy, _)) = civ_query.get_mut(civ_entity_map[&civ1_id]) {
            diplomacy.treaties.insert(civ2_id, treaty.clone());
            diplomacy.relations.insert(civ2_id, DiplomaticRelation {
                value: relation,
                last_contact: sim_time.day as u32,
            });
        }
        if let Ok((_, _, mut diplomacy, _)) = civ_query.get_mut(civ_entity_map[&civ2_id]) {
            diplomacy.treaties.insert(civ1_id, treaty);
            diplomacy.relations.insert(civ1_id, DiplomaticRelation {
                value: relation,
                last_contact: sim_time.day as u32,
            });
        }
    }
    
    for (civ1_id, civ2_id, change) in relation_changes {
        if let Ok((_, _, mut diplomacy, _)) = civ_query.get_mut(civ_entity_map[&civ1_id]) {
            let current = diplomacy.get_relation(civ2_id);
            diplomacy.relations.insert(civ2_id, DiplomaticRelation {
                value: (current + change).clamp(-1.0, 1.0),
                last_contact: sim_time.day as u32,
            });
        }
        if let Ok((_, _, mut diplomacy, _)) = civ_query.get_mut(civ_entity_map[&civ2_id]) {
            let current = diplomacy.get_relation(civ1_id);
            diplomacy.relations.insert(civ1_id, DiplomaticRelation {
                value: (current + change).clamp(-1.0, 1.0),
                last_contact: sim_time.day as u32,
            });
        }
    }
}
