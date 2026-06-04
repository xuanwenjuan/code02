use bevy::prelude::*;
use rand::Rng;

use crate::components::*;
use crate::events::*;
use crate::resources::*;

const GALAXY_COUNT: u32 = 10000;
const INITIAL_CIVILIZATIONS: u32 = 500;

const CIVILIZATION_NAMES: &[&str] = &[
    "Zorvath", "Krynn", "Solarian", "Draconis", "Alpha Centauri",
    "Nova Empire", "Quantum Collective", "Stellar Union", "Void Walkers", "Crystal Hive",
    "Iron Pact", "Golden Concord", "Shadow Reaches", "Ember Alliance", "Frost Giants",
    "Psionic Order", "Mechanicus", "Bio-Swarm", "Aether Knights", "Nebula Council",
    "Phoenix Rising", "Iron Hegemony", "Silver Compact", "Emerald Pact", "Obsidian Guard",
    "Astral Seekers", "Cosmic Raiders", "Voidborn", "Star Forged", "Rift Walkers",
    "Genesis League", "Infinity Accord", "Primal Dawn", "Eternal Twilight", "New Horizons",
    "Ancient Ones", "Youngbloods", "Tech Priests", "War Masters", "Peace Keepers",
    "Trade Lords", "Research Collective", "Military Junta", "Democratic Federation",
    "Imperial Dynasty", "Republic of Stars", "Confederacy", "Hive Mind", "AI Overmind",
];

const GALAXY_PREFIXES: &[&str] = &[
    "Andromeda", "Milky", "Triangulum", "Centaurus", "Whirlpool",
    "Pinwheel", "Sombrero", "Black Eye", "Cartwheel", "Cigar",
    "Comet", "Fireworks", "Medusa", "Tadpole", "Horseshoe",
    "Needle", "Spindle", "Butterfly", "Crab", "Rose",
];

const GALAXY_SUFFIXES: &[&str] = &[
    "Alpha", "Beta", "Gamma", "Delta", "Epsilon",
    "Prime", "Major", "Minor", "Secundus", "Tertius",
    "I", "II", "III", "IV", "V",
    "A", "B", "C", "D", "E",
];

pub fn spawn_galaxies(mut commands: Commands, mut event_writer: EventWriter<HistoryEvent>, sim_time: Res<SimulationTime>) {
    let mut rng = rand::thread_rng();
    
    info!("Spawning {} galaxies...", GALAXY_COUNT);
    
    let mut galaxy_entities: Vec<Entity> = Vec::with_capacity(GALAXY_COUNT as usize);
    
    for galaxy_id in 0..GALAXY_COUNT {
        let x = rng.gen_range(-1000.0..1000.0);
        let y = rng.gen_range(-1000.0..1000.0);
        
        let prefix = GALAXY_PREFIXES[rng.gen_range(0..GALAXY_PREFIXES.len())];
        let suffix = GALAXY_SUFFIXES[rng.gen_range(0..GALAXY_SUFFIXES.len())];
        let name = format!("{}-{} {}", prefix, galaxy_id % 1000, suffix);
        
        let entity = commands.spawn((
            Galaxy {
                id: galaxy_id,
                name: name.clone(),
                position: Vec2::new(x, y),
            },
            Owner::unowned(),
        )).id();
        
        galaxy_entities.push(entity);
    }
    
    info!("Galaxies spawned. Creating initial civilizations...");
    
    let mut galaxy_owners: Vec<Option<u32>> = vec![None; GALAXY_COUNT as usize];
    let mut civ_id = 0;
    
    while civ_id < INITIAL_CIVILIZATIONS {
        let start_galaxy = loop {
            let g = rng.gen_range(0..GALAXY_COUNT) as usize;
            if galaxy_owners[g].is_none() {
                break g;
            }
        };
        
        galaxy_owners[start_galaxy] = Some(civ_id);
        
        commands.entity(galaxy_entities[start_galaxy]).insert(Owner::owned_by(civ_id));
        
        let name_index = rng.gen_range(0..CIVILIZATION_NAMES.len());
        let name = format!("{} {}", CIVILIZATION_NAMES[name_index], civ_id + 1);
        
        let color = Color::hsl(rng.gen_range(0.0..360.0), 0.7, 0.5);
        
        let aggression = rng.gen_range(0.1..0.9);
        let expansionism = rng.gen_range(0.1..0.9);
        let trade_focus = rng.gen_range(0.1..0.9);
        
        let civ = Civilization {
            id: civ_id,
            name: name.clone(),
            color,
            aggression,
            expansionism,
            trade_focus,
            technology_level: rng.gen_range(0.8..1.2),
            population: rng.gen_range(1_000_000..10_000_000),
            age: 0,
            is_active: true,
            civ_type: CivilizationType::Planetary,
            singularities_achieved: 0,
        };
        
        commands.spawn((
            civ,
            Resources::new(),
            Fleet::new(),
            Diplomacy::new(),
            OwnedGalaxies::new(start_galaxy as u32),
        ));
        
        event_writer.send(
            HistoryEvent::new(
                sim_time.day,
                EventType::CivilizationFounded,
                format!("{} was founded in galaxy #{}", name, start_galaxy),
            )
            .with_civilization(civ_id, name)
            .with_galaxy(start_galaxy as u32)
            .with_data(EventData::Population(rng.gen_range(1_000_000..10_000_000))),
        );
        
        civ_id += 1;
    }
    
    info!("Initial civilizations created: {}", INITIAL_CIVILIZATIONS);
}
