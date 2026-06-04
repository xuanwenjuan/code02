use bevy::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Event, Clone, Debug, Serialize, Deserialize)]
pub struct HistoryEvent {
    pub timestamp: u64,
    pub event_type: EventType,
    pub civilization_id: Option<u32>,
    pub civilization_name: Option<String>,
    pub target_id: Option<u32>,
    pub target_name: Option<String>,
    pub galaxy_id: Option<u32>,
    pub description: String,
    pub data: EventData,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum EventType {
    CivilizationFounded,
    CivilizationExpanded,
    CivilizationDeclined,
    CivilizationDestroyed,
    WarDeclared,
    WarEnded,
    BattleFought,
    TerritoryConquered,
    AllianceFormed,
    AllianceBroken,
    TradeAgreementSigned,
    TradeCompleted,
    TechnologyBreakthrough,
    TechnologicalSingularity,
    ResourceShortage,
    ResourceSurplus,
    FleetBuilt,
    FleetDestroyed,
    FleetDispatched,
    FleetArrived,
    DiplomaticIncident,
    DiplomaticImprovement,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum EventData {
    None,
    Population(u64),
    Ships(u32),
    Power(f64),
    Resources {
        energy: f64,
        minerals: f64,
        food: f64,
    },
    BattleResult {
        attacker_ships: u32,
        defender_ships: u32,
        attacker_losses: u32,
        defender_losses: u32,
        winner: u32,
    },
    TerritoryGain {
        galaxy_id: u32,
        galaxy_name: String,
    },
    TechnologyGain {
        tech_name: String,
        level_increase: f32,
    },
    SingularityAscension {
        from_type: String,
        to_type: String,
        tech_level: f32,
    },
    FleetMovement {
        fleet_id: u64,
        ships: u32,
        from_galaxy_id: u32,
        to_galaxy_id: u32,
        travel_days: u32,
    },
}

impl HistoryEvent {
    pub fn new(
        timestamp: u64,
        event_type: EventType,
        description: String,
    ) -> Self {
        Self {
            timestamp,
            event_type,
            civilization_id: None,
            civilization_name: None,
            target_id: None,
            target_name: None,
            galaxy_id: None,
            description,
            data: EventData::None,
        }
    }

    pub fn with_civilization(mut self, id: u32, name: String) -> Self {
        self.civilization_id = Some(id);
        self.civilization_name = Some(name);
        self
    }

    pub fn with_target(mut self, id: u32, name: String) -> Self {
        self.target_id = Some(id);
        self.target_name = Some(name);
        self
    }

    pub fn with_galaxy(mut self, id: u32) -> Self {
        self.galaxy_id = Some(id);
        self
    }

    pub fn with_data(mut self, data: EventData) -> Self {
        self.data = data;
        self
    }
}
