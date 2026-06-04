use bevy::prelude::*;

use crate::database::*;
use crate::events::*;
use crate::resources::*;

pub fn record_events_system(
    db: Res<DatabaseConnection>,
    mut events: EventReader<HistoryEvent>,
    mut stats: ResMut<GalaxyStats>,
    sim_time: Res<SimulationTime>,
) {
    for event in events.read() {
        record_event_to_db(&db, event);
        
        if stats.events_today.len() < 50 {
            let year = event.timestamp / 365;
            let day = (event.timestamp % 365) + 1;
            stats.events_today.push(format!(
                "[Y{} D{}] {}",
                year, day, event.description
            ));
        }
    }
    
    if stats.events_today.len() > 100 {
        stats.events_today.drain(0..50);
    }
}
