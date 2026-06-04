use axum::{
    extract::{State, WebSocketUpgrade, ws::{Message, WebSocket}},
    response::IntoResponse,
};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use crate::room::SharedState;

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum SignalMessage {
    #[serde(rename = "join")]
    Join {
        #[serde(rename = "roomId")]
        room_id: String,
        #[serde(rename = "userId")]
        user_id: String,
        payload: JoinPayload,
    },
    #[serde(rename = "offer")]
    Offer {
        #[serde(rename = "roomId")]
        room_id: String,
        #[serde(rename = "userId")]
        user_id: String,
        #[serde(rename = "targetUserId")]
        target_user_id: String,
        payload: serde_json::Value,
    },
    #[serde(rename = "answer")]
    Answer {
        #[serde(rename = "roomId")]
        room_id: String,
        #[serde(rename = "userId")]
        user_id: String,
        #[serde(rename = "targetUserId")]
        target_user_id: String,
        payload: serde_json::Value,
    },
    #[serde(rename = "ice-candidate")]
    IceCandidate {
        #[serde(rename = "roomId")]
        room_id: String,
        #[serde(rename = "userId")]
        user_id: String,
        #[serde(rename = "targetUserId")]
        target_user_id: String,
        payload: serde_json::Value,
    },
    #[serde(rename = "leave")]
    Leave {
        #[serde(rename = "roomId")]
        room_id: String,
        #[serde(rename = "userId")]
        user_id: String,
    },
    #[serde(rename = "key-exchange")]
    KeyExchange {
        #[serde(rename = "roomId")]
        room_id: String,
        #[serde(rename = "userId")]
        user_id: String,
        #[serde(rename = "targetUserId")]
        target_user_id: String,
        payload: KeyExchangePayload,
    },
}

#[derive(Debug, Deserialize, Serialize)]
pub struct JoinPayload {
    pub public_key: String,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct KeyExchangePayload {
    pub encrypted_symmetric_key: String,
    pub iv: String,
}

#[derive(Debug, Serialize)]
struct OutMessage {
    #[serde(rename = "type")]
    msg_type: String,
    #[serde(rename = "roomId", skip_serializing_if = "Option::is_none")]
    room_id: Option<String>,
    #[serde(rename = "userId", skip_serializing_if = "Option::is_none")]
    user_id: Option<String>,
    #[serde(rename = "targetUserId", skip_serializing_if = "Option::is_none")]
    target_user_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    payload: Option<serde_json::Value>,
}

pub async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<SharedState>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, state))
}

async fn handle_socket(socket: WebSocket, state: SharedState) {
    let (mut sender, mut receiver) = socket.split();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();

    tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if sender.send(Message::Text(msg.into())).await.is_err() {
                break;
            }
        }
    });

    let mut current_room_id: Option<String> = None;
    let mut current_user_id: Option<String> = None;

    while let Some(Ok(msg)) = receiver.next().await {
        match msg {
            Message::Text(text) => {
                let signal: SignalMessage = match serde_json::from_str(&text) {
                    Ok(s) => s,
                    Err(e) => {
                        tracing::warn!("Failed to parse signal message: {}", e);
                        continue;
                    }
                };

                match signal {
                    SignalMessage::Join {
                        room_id,
                        user_id,
                        payload,
                    } => {
                        let existing_users =
                            state.join_room(room_id.clone(), user_id.clone(), payload.public_key.clone(), tx.clone());

                        let room_users_msg = OutMessage {
                            msg_type: "room-users".to_string(),
                            room_id: Some(room_id.clone()),
                            user_id: None,
                            target_user_id: None,
                            payload: Some(serde_json::json!({
                                "users": existing_users,
                            })),
                        };

                        if let Ok(json) = serde_json::to_string(&room_users_msg) {
                            let _ = tx.send(json);
                        }

                        let user_joined_msg = OutMessage {
                            msg_type: "user-joined".to_string(),
                            room_id: Some(room_id.clone()),
                            user_id: Some(user_id.clone()),
                            target_user_id: None,
                            payload: Some(serde_json::json!({
                                "userId": user_id,
                                "publicKey": payload.public_key,
                            })),
                        };

                        if let Ok(json) = serde_json::to_string(&user_joined_msg) {
                            state.broadcast_to_room(&room_id, &user_id, &json);
                        }

                        current_room_id = Some(room_id);
                        current_user_id = Some(user_id);
                    }
                    SignalMessage::Offer {
                        room_id,
                        user_id,
                        target_user_id,
                        payload,
                    } => {
                        let msg = OutMessage {
                            msg_type: "offer".to_string(),
                            room_id: Some(room_id.clone()),
                            user_id: Some(user_id.clone()),
                            target_user_id: Some(target_user_id.clone()),
                            payload: Some(payload),
                        };

                        if let Ok(json) = serde_json::to_string(&msg) {
                            state.send_to_user(&room_id, &target_user_id, &json);
                        }
                    }
                    SignalMessage::Answer {
                        room_id,
                        user_id,
                        target_user_id,
                        payload,
                    } => {
                        let msg = OutMessage {
                            msg_type: "answer".to_string(),
                            room_id: Some(room_id.clone()),
                            user_id: Some(user_id.clone()),
                            target_user_id: Some(target_user_id.clone()),
                            payload: Some(payload),
                        };

                        if let Ok(json) = serde_json::to_string(&msg) {
                            state.send_to_user(&room_id, &target_user_id, &json);
                        }
                    }
                    SignalMessage::IceCandidate {
                        room_id,
                        user_id,
                        target_user_id,
                        payload,
                    } => {
                        let msg = OutMessage {
                            msg_type: "ice-candidate".to_string(),
                            room_id: Some(room_id.clone()),
                            user_id: Some(user_id.clone()),
                            target_user_id: Some(target_user_id.clone()),
                            payload: Some(payload),
                        };

                        if let Ok(json) = serde_json::to_string(&msg) {
                            state.send_to_user(&room_id, &target_user_id, &json);
                        }
                    }
                    SignalMessage::Leave { room_id, user_id } => {
                        handle_leave(&state, &room_id, &user_id);
                        current_room_id = None;
                        current_user_id = None;
                    }
                    SignalMessage::KeyExchange {
                        room_id,
                        user_id,
                        target_user_id,
                        payload,
                    } => {
                        let msg = OutMessage {
                            msg_type: "key-exchange".to_string(),
                            room_id: Some(room_id.clone()),
                            user_id: Some(user_id.clone()),
                            target_user_id: Some(target_user_id.clone()),
                            payload: Some(serde_json::to_value(&payload).unwrap_or_default()),
                        };

                        if let Ok(json) = serde_json::to_string(&msg) {
                            state.send_to_user(&room_id, &target_user_id, &json);
                        }
                    }
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    if let (Some(room_id), Some(user_id)) = (&current_room_id, &current_user_id) {
        handle_leave(&state, room_id, user_id);
    }
}

fn handle_leave(state: &SharedState, room_id: &str, user_id: &str) {
    let removed = state.leave_room(room_id, user_id);
    if removed {
        let user_left_msg = OutMessage {
            msg_type: "user-left".to_string(),
            room_id: Some(room_id.to_string()),
            user_id: Some(user_id.to_string()),
            target_user_id: None,
            payload: Some(serde_json::json!({
                "userId": user_id,
            })),
        };

        if let Ok(json) = serde_json::to_string(&user_left_msg) {
            state.broadcast_to_room(room_id, user_id, &json);
        }
    }
}
