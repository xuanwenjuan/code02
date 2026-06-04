use bevy::prelude::*;

use crate::components::*;
use crate::database::*;
use crate::resources::*;

pub fn update_stats_system(
    db: Res<DatabaseConnection>,
    civ_query: Query<(&Civilization, &Fleet, &OwnedGalaxies)>,
    galaxy_query: Query<&Galaxy>,
    movement_query: Query<&FleetMovement>,
    mut stats: ResMut<GalaxyStats>,
    sim_time: Res<SimulationTime>,
) {
    stats.total_galaxies = galaxy_query.iter().count() as u32;
    
    let active_civs: Vec<_> = civ_query.iter().filter(|(civ, _, _)| civ.is_active).collect();
    stats.active_civilizations = active_civs.len() as u32;
    
    stats.total_population = 0;
    stats.total_ships = 0;
    stats.wars_ongoing = 0;
    stats.alliances_active = 0;
    stats.trade_routes = 0;
    stats.planetary_civs = 0;
    stats.stellar_civs = 0;
    stats.galactic_civs = 0;
    stats.hyperdimensional_civs = 0;
    stats.total_singularities = 0;
    stats.fleets_in_transit = 0;
    stats.total_ships_in_transit = 0;
    
    for (civ, fleet, owned) in &active_civs {
        stats.total_population += civ.population;
        stats.total_ships += fleet.ships;
        stats.total_singularities += civ.singularities_achieved;
        
        match civ.civ_type {
            CivilizationType::Planetary => stats.planetary_civs += 1,
            CivilizationType::Stellar => stats.stellar_civs += 1,
            CivilizationType::Galactic => stats.galactic_civs += 1,
            CivilizationType::Hyperdimensional => stats.hyperdimensional_civs += 1,
        }
        
        if sim_time.day % 365 == 0 && civ.id < 10 {
            record_civilization_stats(
                &db,
                sim_time.day,
                civ.id,
                &civ.name,
                civ.civ_type.name(),
                civ.singularities_achieved,
                civ.population,
                fleet.ships,
                owned.galaxies.len(),
                civ.technology_level,
            );
        }
    }
    
    for movement in movement_query.iter() {
        if movement.days_remaining > 0 {
            stats.fleets_in_transit += 1;
            stats.total_ships_in_transit += movement.ships;
        }
    }
}
