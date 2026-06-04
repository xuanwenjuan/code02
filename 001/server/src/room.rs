use dashmap::DashMap;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::mpsc;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserConnection {
    pub public_key: String,
    #[serde(skip)]
    pub sender: Option<mpsc::UnboundedSender<String>>,
}

#[derive(Debug, Default)]
pub struct Room {
    pub users: HashMap<String, UserConnection>,
}

impl Room {
    pub fn new() -> Self {
        Self {
            users: HashMap::new(),
        }
    }

    pub fn join(&mut self, user_id: String, public_key: String, sender: mpsc::UnboundedSender<String>) -> Vec<UserInfo> {
        let existing_users: Vec<UserInfo> = self
            .users
            .iter()
            .map(|(id, conn)| UserInfo {
                user_id: id.clone(),
                public_key: conn.public_key.clone(),
            })
            .collect();

        self.users.insert(
            user_id,
            UserConnection {
                public_key,
                sender: Some(sender),
            },
        );

        existing_users
    }

    pub fn leave(&mut self, user_id: &str) -> bool {
        self.users.remove(user_id).is_some()
    }

    pub fn get_users(&self) -> Vec<UserInfo> {
        self.users
            .iter()
            .map(|(id, conn)| UserInfo {
                user_id: id.clone(),
                public_key: conn.public_key.clone(),
            })
            .collect()
    }

    pub fn send_to_user(&self, user_id: &str, message: &str) -> bool {
        if let Some(conn) = self.users.get(user_id) {
            if let Some(sender) = &conn.sender {
                return sender.send(message.to_string()).is_ok();
            }
        }
        false
    }

    pub fn broadcast(&self, from_user_id: &str, message: &str) {
        for (id, conn) in &self.users {
            if id != from_user_id {
                if let Some(sender) = &conn.sender {
                    let _ = sender.send(message.to_string());
                }
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserInfo {
    pub user_id: String,
    pub public_key: String,
}

#[derive(Debug)]
pub struct RoomsState {
    pub rooms: DashMap<String, Room>,
}

impl RoomsState {
    pub fn new() -> Self {
        Self {
            rooms: DashMap::new(),
        }
    }

    pub fn join_room(
        &self,
        room_id: String,
        user_id: String,
        public_key: String,
        sender: mpsc::UnboundedSender<String>,
    ) -> Vec<UserInfo> {
        let mut room = self.rooms.entry(room_id).or_insert_with(Room::new);
        room.join(user_id, public_key, sender)
    }

    pub fn leave_room(&self, room_id: &str, user_id: &str) -> bool {
        if let Some(mut room) = self.rooms.get_mut(room_id) {
            let removed = room.leave(user_id);
            if removed && room.users.is_empty() {
                drop(room);
                self.rooms.remove(room_id);
            }
            removed
        } else {
            false
        }
    }

    pub fn get_room_users(&self, room_id: &str) -> Option<Vec<UserInfo>> {
        self.rooms.get(room_id).map(|room| room.get_users())
    }

    pub fn broadcast_to_room(&self, room_id: &str, from_user_id: &str, message: &str) {
        if let Some(room) = self.rooms.get(room_id) {
            room.broadcast(from_user_id, message);
        }
    }

    pub fn send_to_user(&self, room_id: &str, user_id: &str, message: &str) -> bool {
        if let Some(room) = self.rooms.get(room_id) {
            room.send_to_user(user_id, message)
        } else {
            false
        }
    }
}

pub type SharedState = Arc<RoomsState>;
