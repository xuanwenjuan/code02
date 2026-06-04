use bevy::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Component, Clone, Debug, Serialize, Deserialize)]
pub struct Galaxy {
    pub id: u32,
    pub name: String,
    pub position: Vec2,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum CivilizationType {
    Planetary,
    Stellar,
    Galactic,
    Hyperdimensional,
}

impl CivilizationType {
    pub fn name(&self) -> &str {
        match self {
            CivilizationType::Planetary => "行星文明",
            CivilizationType::Stellar => "恒星文明",
            CivilizationType::Galactic => "星系文明",
            CivilizationType::Hyperdimensional => "超维文明",
        }
    }

    pub fn next(&self) -> Option<CivilizationType> {
        match self {
            CivilizationType::Planetary => Some(CivilizationType::Stellar),
            CivilizationType::Stellar => Some(CivilizationType::Galactic),
            CivilizationType::Galactic => Some(CivilizationType::Hyperdimensional),
            CivilizationType::Hyperdimensional => None,
        }
    }

    pub fn tech_threshold(&self) -> f32 {
        match self {
            CivilizationType::Planetary => 5.0,
            CivilizationType::Stellar => 15.0,
            CivilizationType::Galactic => 35.0,
            CivilizationType::Hyperdimensional => f32::INFINITY,
        }
    }

    pub fn production_bonus(&self) -> f64 {
        match self {
            CivilizationType::Planetary => 1.0,
            CivilizationType::Stellar => 1.5,
            CivilizationType::Galactic => 2.5,
            CivilizationType::Hyperdimensional => 5.0,
        }
    }

    pub fn military_bonus(&self) -> f64 {
        match self {
            CivilizationType::Planetary => 1.0,
            CivilizationType::Stellar => 1.3,
            CivilizationType::Galactic => 2.0,
            CivilizationType::Hyperdimensional => 4.0,
        }
    }
}

#[derive(Component, Clone, Debug, Serialize, Deserialize)]
pub struct Civilization {
    pub id: u32,
    pub name: String,
    pub color: Color,
    pub aggression: f32,
    pub expansionism: f32,
    pub trade_focus: f32,
    pub technology_level: f32,
    pub population: u64,
    pub age: u32,
    pub is_active: bool,
    pub civ_type: CivilizationType,
    pub singularities_achieved: u32,
}

#[derive(Component, Clone, Debug, Serialize, Deserialize)]
pub struct Resources {
    pub energy: f64,
    pub minerals: f64,
    pub food: f64,
    pub research: f64,
    pub energy_production: f64,
    pub minerals_production: f64,
    pub food_production: f64,
    pub research_production: f64,
}

impl Resources {
    pub fn new() -> Self {
        Self {
            energy: 1000.0,
            minerals: 500.0,
            food: 800.0,
            research: 100.0,
            energy_production: 10.0,
            minerals_production: 5.0,
            food_production: 8.0,
            research_production: 2.0,
        }
    }
}

#[derive(Component, Clone, Debug, Serialize, Deserialize)]
pub struct Fleet {
    pub ships: u32,
    pub power: f64,
    pub morale: f32,
    pub ships_in_production: u32,
    pub production_progress: f32,
}

impl Fleet {
    pub fn new() -> Self {
        Self {
            ships: 10,
            power: 100.0,
            morale: 0.8,
            ships_in_production: 0,
            production_progress: 0.0,
        }
    }

    pub fn total_power(&self) -> f64 {
        self.ships as f64 * self.power * self.morale as f64
    }
}

#[derive(Component, Clone, Debug, Serialize, Deserialize)]
pub struct FleetMovement {
    pub fleet_id: u64,
    pub owner_civ_id: u32,
    pub ships: u32,
    pub power: f64,
    pub morale: f32,
    pub from_galaxy_id: u32,
    pub to_galaxy_id: u32,
    pub pos_x_int: i64,
    pub pos_y_int: i64,
    pub target_x_int: i64,
    pub target_y_int: i64,
    pub speed_per_day_int: i64,
    pub days_remaining: u32,
    pub total_days: u32,
    pub is_attacker: bool,
}

impl FleetMovement {
    pub const FIXED_POINT_SCALE: i64 = 1_000_000;

    pub fn new(
        fleet_id: u64,
        owner_civ_id: u32,
        ships: u32,
        power: f64,
        morale: f32,
        from_galaxy_id: u32,
        to_galaxy_id: u32,
        from_pos: Vec2,
        to_pos: Vec2,
        speed_per_day: f32,
        is_attacker: bool,
    ) -> Self {
        let dx = to_pos.x - from_pos.x;
        let dy = to_pos.y - from_pos.y;
        let distance = (dx * dx + dy * dy).sqrt();
        let total_days = (distance / speed_per_day).ceil() as u32;

        let pos_x_int = (from_pos.x * Self::FIXED_POINT_SCALE as f32) as i64;
        let pos_y_int = (from_pos.y * Self::FIXED_POINT_SCALE as f32) as i64;
        let target_x_int = (to_pos.x * Self::FIXED_POINT_SCALE as f32) as i64;
        let target_y_int = (to_pos.y * Self::FIXED_POINT_SCALE as f32) as i64;
        let speed_per_day_int = (speed_per_day * Self::FIXED_POINT_SCALE as f32) as i64;

        Self {
            fleet_id,
            owner_civ_id,
            ships,
            power,
            morale,
            from_galaxy_id,
            to_galaxy_id,
            pos_x_int,
            pos_y_int,
            target_x_int,
            target_y_int,
            speed_per_day_int,
            days_remaining: total_days,
            total_days,
            is_attacker,
        }
    }

    pub fn position_float(&self) -> Vec2 {
        Vec2::new(
            self.pos_x_int as f32 / Self::FIXED_POINT_SCALE as f32,
            self.pos_y_int as f32 / Self::FIXED_POINT_SCALE as f32,
        )
    }

    pub fn progress(&self) -> f32 {
        if self.total_days == 0 {
            1.0
        } else {
            1.0 - (self.days_remaining as f32 / self.total_days as f32)
        }
    }

    pub fn advance_days(&mut self, days: u64) -> bool {
        if days == 0 || self.days_remaining == 0 {
            return self.days_remaining == 0;
        }

        let steps = days.min(self.days_remaining as u64);
        
        let dx = self.target_x_int - self.pos_x_int;
        let dy = self.target_y_int - self.pos_y_int;
        let dist_sq = dx as i128 * dx as i128 + dy as i128 * dy as i128;
        
        if dist_sq <= self.speed_per_day_int as i128 * self.speed_per_day_int as i128 {
            self.pos_x_int = self.target_x_int;
            self.pos_y_int = self.target_y_int;
            self.days_remaining = 0;
            return true;
        }

        let dist = (dist_sq as f64).sqrt();
        let norm_x = dx as f64 / dist;
        let norm_y = dy as f64 / dist;

        let move_x = (norm_x * self.speed_per_day_int as f64 * steps as f64) as i64;
        let move_y = (norm_y * self.speed_per_day_int as f64 * steps as f64) as i64;

        self.pos_x_int += move_x;
        self.pos_y_int += move_y;
        self.days_remaining = self.days_remaining.saturating_sub(steps as u32);

        if self.days_remaining == 0 {
            self.pos_x_int = self.target_x_int;
            self.pos_y_int = self.target_y_int;
            return true;
        }

        let remaining_dx = self.target_x_int - self.pos_x_int;
        let remaining_dy = self.target_y_int - self.pos_y_int;
        let remaining_dist_sq = remaining_dx as i128 * remaining_dx as i128 
                              + remaining_dy as i128 * remaining_dy as i128;
        
        if remaining_dist_sq <= self.speed_per_day_int as i128 * self.speed_per_day_int as i128 / 4 {
            self.pos_x_int = self.target_x_int;
            self.pos_y_int = self.target_y_int;
            self.days_remaining = 0;
            return true;
        }

        false
    }
}

#[derive(Component, Clone, Debug, Serialize, Deserialize)]
pub struct Diplomacy {
    pub relations: HashMap<u32, DiplomaticRelation>,
    pub treaties: HashMap<u32, TreatyType>,
}

impl Diplomacy {
    pub fn new() -> Self {
        Self {
            relations: HashMap::new(),
            treaties: HashMap::new(),
        }
    }

    pub fn get_relation(&self, other_id: u32) -> f32 {
        self.relations
            .get(&other_id)
            .map(|r| r.value)
            .unwrap_or(0.0)
    }

    pub fn is_at_war(&self, other_id: u32) -> bool {
        self.treaties
            .get(&other_id)
            .map(|t| *t == TreatyType::War)
            .unwrap_or(false)
    }

    pub fn is_allied(&self, other_id: u32) -> bool {
        self.treaties
            .get(&other_id)
            .map(|t| *t == TreatyType::Alliance)
            .unwrap_or(false)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DiplomaticRelation {
    pub value: f32,
    pub last_contact: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub enum TreatyType {
    None,
    TradeAgreement,
    NonAggression,
    Alliance,
    War,
    Vassal,
}

#[derive(Component, Clone, Debug, Serialize, Deserialize)]
pub struct OwnedGalaxies {
    pub galaxies: Vec<u32>,
}

impl OwnedGalaxies {
    pub fn new(initial: u32) -> Self {
        Self {
            galaxies: vec![initial],
        }
    }
}

#[derive(Component, Clone, Debug, Serialize, Deserialize)]
pub struct Owner {
    pub civilization_id: Option<u32>,
}

impl Owner {
    pub fn unowned() -> Self {
        Self {
            civilization_id: None,
        }
    }

    pub fn owned_by(id: u32) -> Self {
        Self {
            civilization_id: Some(id),
        }
    }
}
