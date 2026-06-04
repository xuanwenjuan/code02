use bevy::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Resource, Clone, Debug, Serialize, Deserialize)]
pub struct SimulationTime {
    pub day: u64,
    pub year: u32,
    pub day_of_year: u16,
}

impl Default for SimulationTime {
    fn default() -> Self {
        Self {
            day: 0,
            year: 0,
            day_of_year: 1,
        }
    }
}

impl SimulationTime {
    pub fn advance_days(&mut self, days: u64) {
        self.day += days;
        self.day_of_year = ((self.day % 365) + 1) as u16;
        self.year = (self.day / 365) as u32;
    }

    pub fn format(&self) -> String {
        format!("Year {} Day {}", self.year, self.day_of_year)
    }
}

#[derive(Resource, Clone, Debug, Serialize, Deserialize)]
pub struct SimulationSpeed {
    pub current_multiplier: u32,
    pub available_multipliers: Vec<u32>,
    pub is_paused: bool,
    pub current_index: usize,
}

impl Default for SimulationSpeed {
    fn default() -> Self {
        Self {
            current_multiplier: 6,
            available_multipliers: vec![6, 12, 24, 120, 360, 720, 1440, 4320, 8640, 43200, 86400],
            is_paused: false,
            current_index: 0,
        }
    }
}

impl SimulationSpeed {
    pub fn increase(&mut self) {
        if self.current_index < self.available_multipliers.len() - 1 {
            self.current_index += 1;
            self.current_multiplier = self.available_multipliers[self.current_index];
        }
    }

    pub fn decrease(&mut self) {
        if self.current_index > 0 {
            self.current_index -= 1;
            self.current_multiplier = self.available_multipliers[self.current_index];
        }
    }

    pub fn toggle_pause(&mut self) {
        self.is_paused = !self.is_paused;
    }
}

#[derive(Resource, Clone, Debug, Default)]
pub struct GalaxyStats {
    pub total_galaxies: u32,
    pub active_civilizations: u32,
    pub total_population: u64,
    pub total_ships: u32,
    pub wars_ongoing: u32,
    pub alliances_active: u32,
    pub trade_routes: u32,
    pub events_today: Vec<String>,
    pub planetary_civs: u32,
    pub stellar_civs: u32,
    pub galactic_civs: u32,
    pub hyperdimensional_civs: u32,
    pub total_singularities: u32,
    pub fleets_in_transit: u32,
    pub total_ships_in_transit: u32,
}

#[derive(Resource, Debug)]
pub struct FleetIdGenerator {
    next_id: u64,
}

impl Default for FleetIdGenerator {
    fn default() -> Self {
        Self { next_id: 1 }
    }
}

impl FleetIdGenerator {
    pub fn next_id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 1;
        id
    }
}

#[derive(Resource, Clone, Debug)]
pub struct FleetSpeedConfig {
    pub base_speed_per_day: f32,
}

impl Default for FleetSpeedConfig {
    fn default() -> Self {
        Self {
            base_speed_per_day: 2.0,
        }
    }
}
