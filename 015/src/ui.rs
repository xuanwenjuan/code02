use dioxus::prelude::*;
use std::sync::Arc;
use tokio::sync::Mutex;
use uuid::Uuid;

use crate::crypto::CryptoService;
use crate::db::Database;
use crate::models::{Email, EmailSummary, KeyPair, MailAccount, MailFolder, PublicKey};
use crate::search_index::SearchEntry;
use crate::search_service::{IndexingState, SearchService};

const PAGE_SIZE: usize = 50;

#[derive(Clone, Copy, PartialEq)]
pub enum ActiveTab {
    Inbox,
    Sent,
    Drafts,
    Compose,
    Keys,
    Accounts,
    Settings,
}

#[derive(Clone, Copy)]
pub struct AppContext {
    pub db: Signal<Arc<Mutex<Database>>>,
    pub current_folder: Signal<String>,
    pub email_summaries: Signal<Vec<EmailSummary>>,
    pub total_email_count: Signal<usize>,
    pub current_page: Signal<usize>,
    pub selected_email_id: Signal<Option<Uuid>>,
    pub selected_email: Signal<Option<Email>>,
    pub decrypting_email: Signal<bool>,
    pub keypairs: Signal<Vec<KeyPair>>,
    pub public_keys: Signal<Vec<PublicKey>>,
    pub accounts: Signal<Vec<MailAccount>>,
    pub passphrase: Signal<String>,
    pub error_message: Signal<Option<String>>,
    pub is_loading: Signal<bool>,
    pub active_tab: Signal<ActiveTab>,
    pub search_service: Signal<Arc<SearchService>>,
    pub search_query: Signal<String>,
    pub search_results: Signal<Vec<SearchEntry>>,
    pub search_active: Signal<bool>,
    pub search_duration_ms: Signal<u64>,
    pub indexing_state: Signal<IndexingState>,
}

impl AppContext {
    pub async fn load_metadata(&self) {
        self.is_loading.set(true);

        if let Ok(kp) = self.load_keypairs().await {
            self.keypairs.set(kp);
        }
        if let Ok(pk) = self.load_public_keys().await {
            self.public_keys.set(pk);
        }
        if let Ok(acc) = self.load_accounts().await {
            self.accounts.set(acc);
        }

        self.load_email_page().await;
        self.is_loading.set(false);
    }

    pub async fn load_email_page(&self) {
        let folder = self.current_folder.read().clone();
        let page = *self.current_page.read();
        let offset = page * PAGE_SIZE;

        let db_arc = self.db.read().clone();
        let db = db_arc.lock().await;
        let count = db.get_email_count_by_folder(&folder).unwrap_or(0);
        self.total_email_count.set(count);

        let encrypted = db
            .get_emails_by_folder_paginated(&folder, offset, PAGE_SIZE)
            .unwrap_or_default();

        drop(db);

        let summaries: Vec<EmailSummary> = encrypted
            .into_iter()
            .map(|enc| EmailSummary {
                id: enc.id,
                subject: "[ENCRYPTED]".to_string(),
                sender: "[ENCRYPTED]".to_string(),
                timestamp: enc.timestamp,
                is_read: enc.is_read,
                is_encrypted: true,
                folder: enc.folder,
                body_preview: "Click to decrypt".to_string(),
            })
            .collect();

        self.email_summaries.set(summaries);
    }

    pub async fn decrypt_and_show_email(&self, email_id: Uuid) {
        self.decrypting_email.set(true);
        self.selected_email_id.set(Some(email_id));

        let db_arc = self.db.read().clone();
        let db = db_arc.lock().await;
        let encrypted = match db.get_email_by_id(email_id) {
            Ok(Some(enc)) => enc,
            _ => {
                self.decrypting_email.set(false);
                self.selected_email.set(None);
                return;
            }
        };
        drop(db);

        let passphrase = self.passphrase.read().clone();
        let keypair_opt = self.keypairs.read().first().cloned();

        if !passphrase.is_empty() {
            if let Some(keypair) = keypair_opt {
                let enc = encrypted;
                let pass = passphrase;
                let decrypt_result = tokio::task::spawn_blocking(move || {
                    CryptoService::decrypt_email(&enc, &keypair, &pass)
                }).await;
                match decrypt_result {
                    Ok(Ok(email)) => {
                        self.selected_email.set(Some(email));
                    }
                    Ok(Err(e)) => {
                        self.error_message.set(Some(format!("Decrypt failed: {}", e)));
                        self.selected_email.set(None);
                    }
                    Err(e) => {
                        self.error_message.set(Some(format!("Task failed: {}", e)));
                        self.selected_email.set(None);
                    }
                }
            } else {
                self.selected_email.set(None);
            }
        } else {
            self.selected_email.set(None);
        }

        self.decrypting_email.set(false);

        let db_arc = self.db.read().clone();
        let db = db_arc.lock().await;
        let _ = db.mark_email_read(email_id, true);
        drop(db);

        let mut updated = self.email_summaries.read().clone();
        for s in updated.iter_mut() {
            if s.id == email_id {
                s.is_read = true;
            }
        }
        self.email_summaries.set(updated);
    }

    pub async fn delete_email(&self, email_id: Uuid) {
        let db_arc = self.db.read().clone();
        let db = db_arc.lock().await;
        let _ = db.delete_email(email_id);
        drop(db);

        if *self.selected_email_id.read() == Some(email_id) {
            self.selected_email.set(None);
            self.selected_email_id.set(None);
        }

        self.load_email_page().await;
    }

    async fn load_keypairs(&self) -> crate::error::Result<Vec<KeyPair>> {
        let db_arc = self.db.read().clone();
        let db = db_arc.lock().await;
        db.get_keypairs()
    }

    async fn load_public_keys(&self) -> crate::error::Result<Vec<PublicKey>> {
        let db_arc = self.db.read().clone();
        let db = db_arc.lock().await;
        db.get_public_keys()
    }

    async fn load_accounts(&self) -> crate::error::Result<Vec<MailAccount>> {
        let db_arc = self.db.read().clone();
        let db = db_arc.lock().await;
        db.get_accounts()
    }

    pub async fn build_search_index(&self) {
        let passphrase = self.passphrase.read().clone();
        if passphrase.is_empty() {
            self.error_message.set(Some("Enter passphrase to build search index".to_string()));
            return;
        }

        let keypair_opt = self.keypairs.read().first().cloned();
        let keypair = match keypair_opt {
            Some(kp) => kp,
            None => {
                self.error_message.set(Some("No keypair available for indexing".to_string()));
                return;
            }
        };

        self.indexing_state.set(IndexingState::Indexing { processed: 0, total: 0 });

        let search_svc = self.search_service.read().clone();
        let db_arc = self.db.read().clone();

        match search_svc.build_index(&db_arc, &keypair, &passphrase).await {
            Ok(count) => {
                self.indexing_state.set(IndexingState::Complete { total: count });
            }
            Err(e) => {
                self.indexing_state.set(IndexingState::Error(format!("{}", e)));
            }
        }
    }

    pub async fn perform_search(&self, query: &str) {
        if query.trim().is_empty() {
            self.search_active.set(false);
            self.search_results.set(Vec::new());
            return;
        }

        self.search_active.set(true);
        let search_svc = self.search_service.read().clone();

        let indexed = search_svc.indexed_count().await;
        if indexed == 0 {
            self.error_message.set(Some("Search index is empty. Build index first.".to_string()));
            self.search_active.set(false);
            return;
        }

        let results = search_svc.search(query).await;
        self.search_results.set(results.entries);
        self.search_duration_ms.set(results.search_duration_ms);
    }

    pub async fn clear_search(&self) {
        self.search_active.set(false);
        self.search_query.set(String::new());
        self.search_results.set(Vec::new());
    }
}

#[component]
pub fn App() -> Element {
    let db = use_signal(|| Arc::new(Mutex::new(Database::new().unwrap())));
    let current_folder = use_signal(|| "INBOX".to_string());
    let email_summaries = use_signal(Vec::<EmailSummary>::new);
    let total_email_count = use_signal(|| 0usize);
    let current_page = use_signal(|| 0usize);
    let selected_email_id = use_signal(|| None::<Uuid>);
    let selected_email = use_signal(|| None::<Email>);
    let decrypting_email = use_signal(|| false);
    let keypairs = use_signal(Vec::<KeyPair>::new);
    let public_keys = use_signal(Vec::<PublicKey>::new);
    let accounts = use_signal(Vec::<MailAccount>::new);
    let passphrase = use_signal(String::new);
    let error_message = use_signal(|| None::<String>);
    let is_loading = use_signal(|| false);
    let active_tab = use_signal(|| ActiveTab::Inbox);
    let search_service = use_signal(|| Arc::new(SearchService::new()));
    let search_query = use_signal(String::new);
    let search_results = use_signal(Vec::<SearchEntry>::new);
    let search_active = use_signal(|| false);
    let search_duration_ms = use_signal(|| 0u64);
    let indexing_state = use_signal(|| IndexingState::Idle);

    let ctx = AppContext {
        db,
        current_folder,
        email_summaries,
        total_email_count,
        current_page,
        selected_email_id,
        selected_email,
        decrypting_email,
        keypairs,
        public_keys,
        accounts,
        passphrase,
        error_message,
        is_loading,
        active_tab,
        search_service,
        search_query,
        search_results,
        search_active,
        search_duration_ms,
        indexing_state,
    };

    use_context_provider(|| ctx);

    use_future(move || {
        let ctx = ctx;
        async move {
            ctx.load_metadata().await;
        }
    });

    rsx! {
        div {
            class: "app-container",
            style: "display: flex; flex-direction: column; height: 100vh; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f5f5f5;",

            Header {}
            div {
                class: "main-content",
                style: "display: flex; flex: 1; overflow: hidden;",

                Sidebar {}
                MainPanel {}
            }
            StatusBar {}
        }
    }
}

#[component]
fn Header() -> Element {
    let ctx: AppContext = use_context();

    rsx! {
        div {
            class: "header",
            style: "background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 16px 24px; display: flex; align-items: center; justify-content: space-between; box-shadow: 0 2px 8px rgba(0,0,0,0.1);",

            h1 {
                style: "margin: 0; font-size: 24px; font-weight: 600;",
                "🔒 SecureMail"
            }

            div {
                style: "display: flex; align-items: center; gap: 12px;",

                div {
                    style: "display: flex; align-items: center; gap: 6px; background: rgba(255,255,255,0.15); border-radius: 6px; padding: 2px 4px;",

                    input {
                        r#type: "text",
                        placeholder: "🔍 Search encrypted emails...",
                        value: "{ctx.search_query}",
                        oninput: move |e| {
                            ctx.search_query.set(e.value());
                        },
                        onkeydown: move |e| {
                            if e.key() == Key::Enter {
                                let query = ctx.search_query.read().clone();
                                let ctx = ctx;
                                spawn(async move {
                                    ctx.perform_search(&query).await;
                                });
                            }
                            if e.key() == Key::Escape {
                                let ctx = ctx;
                                spawn(async move {
                                    ctx.clear_search().await;
                                });
                            }
                        },
                        style: "padding: 8px 12px; border: none; border-radius: 6px; font-size: 14px; outline: none; min-width: 240px; background: rgba(255,255,255,0.95); color: #333;",
                    }

                    button {
                        onclick: move |_| {
                            let query = ctx.search_query.read().clone();
                            let ctx = ctx;
                            spawn(async move {
                                ctx.perform_search(&query).await;
                            });
                        },
                        style: "padding: 8px 12px; background: rgba(255,255,255,0.2); border: none; border-radius: 4px; color: white; cursor: pointer; font-size: 14px;",
                        "🔍"
                    }

                    if *ctx.search_active.read() {
                        button {
                            onclick: move |_| {
                                let ctx = ctx;
                                spawn(async move {
                                    ctx.clear_search().await;
                                });
                            },
                            style: "padding: 8px 8px; background: rgba(239,83,80,0.6); border: none; border-radius: 4px; color: white; cursor: pointer; font-size: 14px;",
                            "✕"
                        }
                    }
                }

                input {
                    r#type: "password",
                    placeholder: "Enter passphrase...",
                    value: "{ctx.passphrase}",
                    oninput: move |e| {
                        ctx.passphrase.set(e.value());
                    },
                    onchange: move |_| {
                        let ctx = ctx;
                        spawn(async move {
                            ctx.load_metadata().await;
                        });
                    },
                    style: "padding: 8px 12px; border: none; border-radius: 6px; font-size: 14px; outline: none; min-width: 180px;",
                }

                button {
                    onclick: move |_| {
                        let ctx = ctx;
                        spawn(async move {
                            ctx.load_metadata().await;
                        });
                    },
                    style: "padding: 8px 16px; background: rgba(255,255,255,0.2); border: none; border-radius: 6px; color: white; cursor: pointer; font-size: 14px;",
                    "🔄 Refresh"
                }
            }
        }
    }
}

#[component]
fn Sidebar() -> Element {
    let ctx: AppContext = use_context();

    let folders = [
        (ActiveTab::Inbox, "📥", "Inbox"),
        (ActiveTab::Sent, "📤", "Sent"),
        (ActiveTab::Drafts, "📝", "Drafts"),
        (ActiveTab::Compose, "✏️", "Compose"),
        (ActiveTab::Keys, "🔑", "Keys"),
        (ActiveTab::Accounts, "📧", "Accounts"),
        (ActiveTab::Settings, "⚙️", "Settings"),
    ];

    let total = *ctx.total_email_count.read();

    rsx! {
        div {
            class: "sidebar",
            style: "width: 220px; background: white; border-right: 1px solid #e0e0e0; padding: 16px 0; overflow-y: auto;",

            for (tab, icon, label) in folders.iter() {
                div {
                    key: "{label}",
                    class: "sidebar-item",
                    onclick: move |_| {
                        ctx.active_tab.set(*tab);
                        match tab {
                            ActiveTab::Inbox => ctx.current_folder.set("INBOX".to_string()),
                            ActiveTab::Sent => ctx.current_folder.set("Sent".to_string()),
                            ActiveTab::Drafts => ctx.current_folder.set("Drafts".to_string()),
                            _ => {}
                        }
                        ctx.current_page.set(0);
                        ctx.selected_email.set(None);
                        ctx.selected_email_id.set(None);
                        let ctx = ctx;
                        spawn(async move {
                            ctx.load_email_page().await;
                        });
                    },
                    style: "padding: 12px 20px; cursor: pointer; display: flex; align-items: center; gap: 12px; transition: background 0.2s; {if ctx.active_tab == *tab {'background: #f0f4ff; color: #667eea; font-weight: 500; border-left: 3px solid #667eea;'} else {''}}",

                    span { style: "font-size: 18px;", "{icon}" }
                    span { "{label}" }
                }
            }

            div {
                style: "margin-top: 24px; padding: 16px; border-top: 1px solid #e0e0e0;",
                div { style: "font-size: 12px; color: #666; margin-bottom: 8px;", "Total: {total}" }
                div { style: "font-size: 12px; color: #666; margin-bottom: 8px;", "Keys: {ctx.keypairs.read().len()}" }
                div { style: "font-size: 12px; color: #666;", "Accounts: {ctx.accounts.read().len()}" }
            }
        }
    }
}

#[component]
fn MainPanel() -> Element {
    let ctx: AppContext = use_context();
    let tab = *ctx.active_tab.read();

    rsx! {
        div {
            class: "main-panel",
            style: "flex: 1; display: flex; overflow: hidden;",

            match tab {
                ActiveTab::Inbox | ActiveTab::Sent | ActiveTab::Drafts => rsx! {
                    EmailListView {}
                },
                ActiveTab::Compose => rsx! {
                    ComposeView {}
                },
                ActiveTab::Keys => rsx! {
                    KeysView {}
                },
                ActiveTab::Accounts => rsx! {
                    AccountsView {}
                },
                ActiveTab::Settings => rsx! {
                    SettingsView {}
                },
            }
        }
    }
}

#[component]
fn EmailListView() -> Element {
    let ctx: AppContext = use_context();
    let search_active = *ctx.search_active.read();
    let search_results = ctx.search_results.read().clone();
    let search_duration = *ctx.search_duration_ms.read();
    let summaries = ctx.email_summaries.read().clone();
    let total = *ctx.total_email_count.read();
    let page = *ctx.current_page.read();
    let total_pages = if total == 0 { 1 } else { (total + PAGE_SIZE - 1) / PAGE_SIZE };
    let showing_start = if total == 0 { 0 } else { page * PAGE_SIZE + 1 };
    let showing_end = std::cmp::min((page + 1) * PAGE_SIZE, total);
    let selected_id = *ctx.selected_email_id.read();
    let selected_email = ctx.selected_email.read().clone();
    let indexing_state = *ctx.indexing_state.read();

    rsx! {
        div {
            class: "email-list-container",
            style: "display: flex; flex: 1; overflow: hidden;",

            div {
                class: "email-list",
                style: "width: 380px; background: white; border-right: 1px solid #e0e0e0; display: flex; flex-direction: column;",

                if search_active {
                    div {
                        style: "padding: 8px 16px; background: #e3f2fd; border-bottom: 1px solid #90caf9; display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #1565c0; flex-shrink: 0;",
                        span { "🔍 Found {search_results.len()} results ({search_duration}ms)" }
                        button {
                            onclick: move |_| {
                                let ctx = ctx;
                                spawn(async move {
                                    ctx.clear_search().await;
                                });
                            },
                            style: "padding: 2px 8px; background: transparent; border: 1px solid #1565c0; color: #1565c0; border-radius: 4px; cursor: pointer; font-size: 12px;",
                            "✕ Clear"
                        }
                    }
                } else if total > 0 {
                    div {
                        style: "padding: 8px 16px; background: #fafafa; border-bottom: 1px solid #e0e0e0; display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #666; flex-shrink: 0;",
                        span { "{showing_start}-{showing_end} of {total}" }
                        div {
                            style: "display: flex; gap: 4px;",

                            button {
                                disabled: page == 0,
                                onclick: move |_| {
                                    if page > 0 {
                                        ctx.current_page.set(page - 1);
                                        ctx.selected_email.set(None);
                                        ctx.selected_email_id.set(None);
                                        let ctx = ctx;
                                        spawn(async move {
                                            ctx.load_email_page().await;
                                        });
                                    }
                                },
                                style: "padding: 4px 8px; border: 1px solid #ddd; background: white; border-radius: 4px; cursor: pointer; font-size: 12px; {if page == 0 {'opacity: 0.5; cursor: not-allowed;'} else {''}}",
                                "◀ Prev"
                            }

                            span {
                                style: "padding: 4px 8px; font-size: 12px;",
                                "Page {page + 1}/{total_pages}"
                            }

                            button {
                                disabled: page + 1 >= total_pages,
                                onclick: move |_| {
                                    if page + 1 < total_pages {
                                        ctx.current_page.set(page + 1);
                                        ctx.selected_email.set(None);
                                        ctx.selected_email_id.set(None);
                                        let ctx = ctx;
                                        spawn(async move {
                                            ctx.load_email_page().await;
                                        });
                                    }
                                },
                                style: "padding: 4px 8px; border: 1px solid #ddd; background: white; border-radius: 4px; cursor: pointer; font-size: 12px; {if page + 1 >= total_pages {'opacity: 0.5; cursor: not-allowed;'} else {''}}",
                                "Next ▶"
                            }
                        }
                    }
                }

                if !search_active {
                    div {
                        style: "padding: 6px 16px; background: #f8f9fa; border-bottom: 1px solid #e0e0e0; display: flex; justify-content: space-between; align-items: center; flex-shrink: 0;",

                        {
                            let index_info = match indexing_state {
                                IndexingState::Idle => "Index: not built".to_string(),
                                IndexingState::Indexing { processed, total } => format!("Indexing: {}/{}", processed, total),
                                IndexingState::Complete { total } => format!("Index: {} emails", total),
                                IndexingState::Error(ref e) => format!("Index error: {}", e),
                            };
                            rsx! {
                                span { style: "font-size: 11px; color: #888;", "{index_info}" }
                            }
                        }

                        button {
                            onclick: move |_| {
                                let ctx = ctx;
                                spawn(async move {
                                    ctx.build_search_index().await;
                                });
                            },
                            style: "padding: 3px 10px; background: #667eea; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 11px;",
                            "🔨 Build Index"
                        }
                    }
                }

                div {
                    style: "flex: 1; overflow-y: auto;",

                    if search_active {
                        if search_results.is_empty() {
                            div {
                                style: "padding: 40px; text-align: center; color: #999;",
                                p { style: "font-size: 48px; margin: 0;", "🔍" }
                                p { "No results found" }
                            }
                        } else {
                            for entry in search_results.iter() {
                                SearchResultItem {
                                    key: "{entry.id}",
                                    entry: entry.clone(),
                                    selected: selected_id == Some(entry.id),
                                }
                            }
                        }
                    } else if summaries.is_empty() {
                        div {
                            style: "padding: 40px; text-align: center; color: #999;",
                            p { style: "font-size: 48px; margin: 0;", "📭" }
                            p { "No emails in this folder" }
                        }
                    } else {
                        for summary in summaries.iter() {
                            EmailListItem {
                                key: "{summary.id}",
                                summary: summary.clone(),
                                selected: selected_id == Some(summary.id),
                            }
                        }
                    }
                }
            }

            div {
                class: "email-detail",
                style: "flex: 1; background: white; overflow-y: auto; padding: 24px;",

                if *ctx.decrypting_email.read() {
                    div {
                        style: "display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #667eea;",
                        p { style: "font-size: 48px; margin: 0;", "🔓" }
                        p { style: "font-size: 16px; margin-top: 16px;", "Decrypting..." }
                    }
                } else if let Some(email) = selected_email.as_ref() {
                    EmailDetailView { email: email.clone() }
                } else if selected_id.is_some() {
                    div {
                        style: "display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #999;",
                        p { style: "font-size: 48px; margin: 0;", "🔐" }
                        p { style: "font-size: 16px; margin-top: 16px;", "Enter passphrase to decrypt" }
                    }
                } else {
                    div {
                        style: "display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #999;",
                        p { style: "font-size: 64px; margin: 0;", "✉️" }
                        p { style: "font-size: 16px; margin-top: 16px;", "Select an email to read" }
                    }
                }
            }
        }
    }
}

#[component]
fn EmailListItem(summary: EmailSummary, selected: bool) -> Element {
    let ctx: AppContext = use_context();
    let date = summary.timestamp.format("%Y-%m-%d %H:%M").to_string();

    rsx! {
        div {
            class: "email-item",
            onclick: move |_| {
                let email_id = summary.id;
                let ctx = ctx;
                spawn(async move {
                    ctx.decrypt_and_show_email(email_id).await;
                });
            },
            style: "padding: 16px; border-bottom: 1px solid #f0f0f0; cursor: pointer; transition: background 0.15s; {if selected {'background: #f0f4ff;'} else {''}} {if !summary.is_read {'font-weight: 600; background: #fafafa;'} else {''}}",

            div {
                style: "display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;",

                span {
                    style: "font-size: 14px; color: #333; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1;",
                    "{summary.sender}"
                }

                span {
                    style: "font-size: 12px; color: #999; margin-left: 8px;",
                    "{date}"
                }
            }

            div {
                style: "font-size: 14px; color: #333; margin-bottom: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;",
                "{summary.subject}"
            }

            div {
                style: "font-size: 13px; color: #666; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;",
                "{summary.body_preview}"
            }

            if summary.is_encrypted {
                span {
                    style: "display: inline-block; margin-top: 8px; padding: 2px 8px; background: #e8f5e9; color: #2e7d32; border-radius: 12px; font-size: 11px;",
                    "🔒 Encrypted"
                }
            }
        }
    }
}

#[component]
fn SearchResultItem(entry: SearchEntry, selected: bool) -> Element {
    let ctx: AppContext = use_context();
    let date = entry.timestamp.format("%Y-%m-%d %H:%M").to_string();

    rsx! {
        div {
            class: "search-result-item",
            onclick: move |_| {
                let email_id = entry.id;
                let ctx = ctx;
                spawn(async move {
                    ctx.decrypt_and_show_email(email_id).await;
                });
            },
            style: "padding: 16px; border-bottom: 1px solid #f0f0f0; cursor: pointer; transition: background 0.15s; {if selected {'background: #e3f2fd;'} else {''}} background: #f8fbff;",

            div {
                style: "display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;",

                span {
                    style: "font-size: 14px; color: #1565c0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1;",
                    "{entry.sender}"
                }

                span {
                    style: "font-size: 12px; color: #999; margin-left: 8px;",
                    "{date}"
                }
            }

            div {
                style: "font-size: 14px; color: #333; margin-bottom: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500;",
                "{entry.subject}"
            }

            div {
                style: "font-size: 13px; color: #666; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;",
                "{entry.body_snippet}"
            }

            div {
                style: "margin-top: 6px; display: flex; gap: 6px;",

                span {
                    style: "padding: 1px 6px; background: #e8f5e9; color: #2e7d32; border-radius: 10px; font-size: 10px;",
                    "🔒"
                }
                span {
                    style: "padding: 1px 6px; background: #e3f2fd; color: #1565c0; border-radius: 10px; font-size: 10px;",
                    "{entry.folder}"
                }
            }
        }
    }
}

#[component]
fn EmailDetailView(email: Email) -> Element {
    let ctx: AppContext = use_context();
    let date = email.timestamp.format("%A, %B %d, %Y at %H:%M").to_string();

    rsx! {
        div {
            class: "email-detail-content",

            div {
                style: "border-bottom: 1px solid #e0e0e0; padding-bottom: 16px; margin-bottom: 24px;",

                h2 {
                    style: "margin: 0 0 16px 0; font-size: 20px; color: #333;",
                    "{email.subject}"
                }

                div {
                    style: "display: flex; gap: 16px; margin-bottom: 8px;",
                    span { style: "color: #666; min-width: 80px;", "From:" }
                    span { style: "color: #333;", "{email.sender}" }
                }

                div {
                    style: "display: flex; gap: 16px; margin-bottom: 8px;",
                    span { style: "color: #666; min-width: 80px;", "To:" }
                    span { style: "color: #333;", "{email.recipients.join(\", \")}" }
                }

                div {
                    style: "display: flex; gap: 16px;",
                    span { style: "color: #666; min-width: 80px;", "Date:" }
                    span { style: "color: #666;", "{date}" }
                }

                if email.is_encrypted {
                    div {
                        style: "margin-top: 12px; padding: 8px 12px; background: #e8f5e9; border-radius: 6px; font-size: 13px; color: #2e7d32; display: inline-block;",
                        "🔒 This email was decrypted on-the-fly and stored encrypted locally"
                    }
                }
            }

            div {
                class: "email-body",
                style: "line-height: 1.6; color: #333; white-space: pre-wrap; font-size: 15px;",
                "{email.body}"
            }

            div {
                style: "margin-top: 24px; display: flex; gap: 12px;",

                button {
                    onclick: move |_| {
                        ctx.active_tab.set(ActiveTab::Compose);
                    },
                    style: "padding: 10px 20px; background: #667eea; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 14px;",
                    "↩️ Reply"
                }

                button {
                    onclick: move |_| {
                        let email_id = email.id;
                        let ctx = ctx;
                        spawn(async move {
                            ctx.delete_email(email_id).await;
                        });
                    },
                    style: "padding: 10px 20px; background: #ef5350; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 14px;",
                    "🗑️ Delete"
                }
            }
        }
    }
}

#[component]
fn ComposeView() -> Element {
    let ctx: AppContext = use_context();
    let to = use_signal(String::new);
    let subject = use_signal(String::new);
    let body = use_signal(String::new);
    let encrypt = use_signal(|| true);

    rsx! {
        div {
            class: "compose-view",
            style: "flex: 1; padding: 24px; background: white; overflow-y: auto;",

            h2 { style: "margin: 0 0 24px 0; font-size: 20px; color: #333;", "✏️ Compose New Email" }

            div {
                style: "display: flex; flex-direction: column; gap: 16px; max-width: 800px;",

                div {
                    label { style: "display: block; margin-bottom: 6px; font-weight: 500; color: #333;", "To:" }
                    input {
                        r#type: "email",
                        placeholder: "recipient@example.com",
                        value: "{to}",
                        oninput: move |e| to.set(e.value()),
                        style: "width: 100%; padding: 12px; border: 1px solid #ddd; border-radius: 6px; font-size: 14px; outline: none;",
                    }
                }

                div {
                    label { style: "display: block; margin-bottom: 6px; font-weight: 500; color: #333;", "Subject:" }
                    input {
                        r#type: "text",
                        placeholder: "Email subject",
                        value: "{subject}",
                        oninput: move |e| subject.set(e.value()),
                        style: "width: 100%; padding: 12px; border: 1px solid #ddd; border-radius: 6px; font-size: 14px; outline: none;",
                    }
                }

                div {
                    label { style: "display: block; margin-bottom: 6px; font-weight: 500; color: #333;", "Message:" }
                    textarea {
                        placeholder: "Write your message here...",
                        value: "{body}",
                        oninput: move |e| body.set(e.value()),
                        style: "width: 100%; padding: 12px; border: 1px solid #ddd; border-radius: 6px; font-size: 14px; outline: none; min-height: 300px; resize: vertical; font-family: inherit;",
                    }
                }

                div {
                    style: "display: flex; align-items: center; gap: 8px;",
                    input {
                        r#type: "checkbox",
                        id: "encrypt",
                        checked: encrypt(),
                        onchange: move |_| encrypt.set(!encrypt()),
                    }
                    label {
                        r#for: "encrypt",
                        style: "color: #333; cursor: pointer;",
                        "🔒 Encrypt this email (recommended)"
                    }
                }

                div {
                    style: "display: flex; gap: 12px; margin-top: 16px;",

                    button {
                        onclick: move |_| {
                            let to_val = to.read().clone();
                            let subject_val = subject.read().clone();
                            let body_val = body.read().clone();
                            let should_encrypt = encrypt();
                            let ctx = ctx;

                            spawn(async move {
                                ctx.is_loading.set(true);

                                let recipients: Vec<String> = to_val
                                    .split(',')
                                    .map(|s| s.trim().to_string())
                                    .filter(|s| !s.is_empty())
                                    .collect();

                                let email = Email {
                                    id: Uuid::new_v4(),
                                    subject: subject_val,
                                    sender: ctx.accounts.read().first().map(|a| a.email.clone()).unwrap_or_default(),
                                    recipients,
                                    body: body_val,
                                    timestamp: chrono::Utc::now(),
                                    is_read: true,
                                    is_encrypted: should_encrypt,
                                    folder: "Sent".to_string(),
                                };

                                let db_arc = ctx.db.read().clone();
                                let db = db_arc.lock().await;
                                let keypairs = db.get_keypairs().unwrap_or_default();
                                let kp_first = keypairs.first().cloned();
                                drop(db);

                                if let Some(kp) = kp_first {
                                    let pub_key = PublicKey {
                                        id: Uuid::new_v4(),
                                        name: kp.name.clone(),
                                        email: kp.email.clone(),
                                        public_key_armored: kp.public_key_armored.clone(),
                                        fingerprint: kp.fingerprint.clone(),
                                        created_at: chrono::Utc::now(),
                                    };
                                    let enc_result = tokio::task::spawn_blocking(move || {
                                        CryptoService::encrypt_email(&email, &pub_key)
                                    }).await;
                                    if let Ok(Ok(enc)) = enc_result {
                                        let db_arc = ctx.db.read().clone();
                                        let db = db_arc.lock().await;
                                        let _ = db.save_email(&enc);
                                    }
                                }

                                to.set(String::new());
                                subject.set(String::new());
                                body.set(String::new());
                                ctx.active_tab.set(ActiveTab::Sent);
                                ctx.current_folder.set("Sent".to_string());
                                ctx.current_page.set(0);

                                ctx.load_email_page().await;
                                ctx.is_loading.set(false);
                            });
                        },
                        style: "padding: 12px 32px; background: #667eea; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 15px; font-weight: 500;",
                        "📤 Send"
                    }

                    button {
                        onclick: move |_| {
                            to.set(String::new());
                            subject.set(String::new());
                            body.set(String::new());
                        },
                        style: "padding: 12px 24px; background: #e0e0e0; color: #333; border: none; border-radius: 6px; cursor: pointer; font-size: 15px;",
                        "Clear"
                    }
                }
            }
        }
    }
}

#[component]
fn KeysView() -> Element {
    let ctx: AppContext = use_context();
    let show_generate = use_signal(|| false);
    let show_import = use_signal(|| false);
    let name = use_signal(String::new);
    let email = use_signal(String::new);
    let passphrase = use_signal(String::new);
    let import_data = use_signal(String::new);
    let import_passphrase = use_signal(String::new);

    rsx! {
        div {
            class: "keys-view",
            style: "flex: 1; padding: 24px; background: white; overflow-y: auto;",

            div {
                style: "display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px;",
                h2 { style: "margin: 0; font-size: 20px; color: #333;", "🔑 Key Management" }
                div {
                    style: "display: flex; gap: 8px;",
                    button {
                        onclick: move |_| { show_generate.set(true); show_import.set(false); },
                        style: "padding: 10px 20px; background: #667eea; color: white; border: none; border-radius: 6px; cursor: pointer;",
                        "+ Generate Key"
                    }
                    button {
                        onclick: move |_| { show_import.set(true); show_generate.set(false); },
                        style: "padding: 10px 20px; background: #42a5f5; color: white; border: none; border-radius: 6px; cursor: pointer;",
                        "📥 Import Key"
                    }
                }
            }

            if show_generate() {
                div {
                    style: "background: #f5f5f5; padding: 20px; border-radius: 8px; margin-bottom: 24px;",
                    h3 { style: "margin-top: 0;", "Generate New Key Pair" }
                    div { style: "display: flex; flex-direction: column; gap: 12px;",
                        div {
                            label { "Name:" }
                            input { value: "{name}", oninput: move |e| name.set(e.value()), style: "padding: 8px; border: 1px solid #ddd; border-radius: 4px;" }
                        }
                        div {
                            label { "Email:" }
                            input { r#type: "email", value: "{email}", oninput: move |e| email.set(e.value()), style: "padding: 8px; border: 1px solid #ddd; border-radius: 4px;" }
                        }
                        div {
                            label { "Passphrase:" }
                            input { r#type: "password", value: "{passphrase}", oninput: move |e| passphrase.set(e.value()), style: "padding: 8px; border: 1px solid #ddd; border-radius: 4px;" }
                        }
                        div { style: "display: flex; gap: 8px;",
                            button {
                                onclick: move |_| {
                                    let n = name.read().clone();
                                    let e = email.read().clone();
                                    let p = passphrase.read().clone();
                                    let ctx = ctx;
                                    spawn(async move {
                                        let kp_result = tokio::task::spawn_blocking(move || {
                                            CryptoService::generate_keypair(&n, &e, &p)
                                        }).await;
                                        match kp_result {
                                            Ok(Ok(kp)) => {
                                                let db_arc = ctx.db.read().clone();
                                                let db = db_arc.lock().await;
                                                let _ = db.save_keypair(&kp);
                                                let pub_key = PublicKey {
                                                    id: Uuid::new_v4(),
                                                    name: kp.name.clone(),
                                                    email: kp.email.clone(),
                                                    public_key_armored: kp.public_key_armored.clone(),
                                                    fingerprint: kp.fingerprint.clone(),
                                                    created_at: kp.created_at,
                                                };
                                                let _ = db.save_public_key(&pub_key);
                                                drop(db);
                                                ctx.load_metadata().await;
                                                name.set(String::new());
                                                email.set(String::new());
                                                passphrase.set(String::new());
                                                show_generate.set(false);
                                            }
                                            Ok(Err(err)) => ctx.error_message.set(Some(format!("Generation failed: {}", err))),
                                            Err(err) => ctx.error_message.set(Some(format!("Task failed: {}", err))),
                                        }
                                    });
                                },
                                style: "padding: 10px 20px; background: #4caf50; color: white; border: none; border-radius: 4px; cursor: pointer;",
                                "Generate"
                            }
                            button {
                                onclick: move |_| show_generate.set(false),
                                style: "padding: 10px 20px; background: #9e9e9e; color: white; border: none; border-radius: 4px; cursor: pointer;",
                                "Cancel"
                            }
                        }
                    }
                }
            }

            if show_import() {
                div {
                    style: "background: #f5f5f5; padding: 20px; border-radius: 8px; margin-bottom: 24px;",
                    h3 { style: "margin-top: 0;", "Import Key Pair" }
                    div { style: "display: flex; flex-direction: column; gap: 12px;",
                        div {
                            label { "Paste Key Data:" }
                            textarea { value: "{import_data}", oninput: move |e| import_data.set(e.value()), style: "padding: 8px; border: 1px solid #ddd; border-radius: 4px; min-height: 150px; font-family: monospace;" }
                        }
                        div {
                            label { "Passphrase:" }
                            input { r#type: "password", value: "{import_passphrase}", oninput: move |e| import_passphrase.set(e.value()), style: "padding: 8px; border: 1px solid #ddd; border-radius: 4px;" }
                        }
                        div { style: "display: flex; gap: 8px;",
                            button {
                                onclick: move |_| {
                                    let data = import_data.read().clone();
                                    let p = import_passphrase.read().clone();
                                    let ctx = ctx;
                                    spawn(async move {
                                        let import_result = tokio::task::spawn_blocking(move || {
                                            CryptoService::import_keypair(&data, &p)
                                        }).await;
                                        match import_result {
                                            Ok(Ok(mut kp)) => {
                                                if kp.name.is_empty() { kp.name = "Imported Key".to_string(); }
                                                let db_arc = ctx.db.read().clone();
                                                let db = db_arc.lock().await;
                                                let _ = db.save_keypair(&kp);
                                                let pub_key = PublicKey {
                                                    id: Uuid::new_v4(),
                                                    name: kp.name.clone(),
                                                    email: kp.email.clone(),
                                                    public_key_armored: kp.public_key_armored.clone(),
                                                    fingerprint: kp.fingerprint.clone(),
                                                    created_at: kp.created_at,
                                                };
                                                let _ = db.save_public_key(&pub_key);
                                                drop(db);
                                                ctx.load_metadata().await;
                                                import_data.set(String::new());
                                                import_passphrase.set(String::new());
                                                show_import.set(false);
                                            }
                                            Ok(Err(err)) => ctx.error_message.set(Some(format!("Import failed: {}", err))),
                                            Err(err) => ctx.error_message.set(Some(format!("Task failed: {}", err))),
                                        }
                                    });
                                },
                                style: "padding: 10px 20px; background: #4caf50; color: white; border: none; border-radius: 4px; cursor: pointer;",
                                "Import"
                            }
                            button {
                                onclick: move |_| show_import.set(false),
                                style: "padding: 10px 20px; background: #9e9e9e; color: white; border: none; border-radius: 4px; cursor: pointer;",
                                "Cancel"
                            }
                        }
                    }
                }
            }

            h3 { style: "color: #333; margin-top: 24px;", "Your Key Pairs ({ctx.keypairs.read().len()})" }

            if ctx.keypairs.read().is_empty() {
                p { style: "color: #999;", "No keys yet. Generate or import a key pair to get started." }
            } else {
                for kp in ctx.keypairs.read().iter() {
                    KeyCard { keypair: kp.clone() }
                }
            }

            h3 { style: "color: #333; margin-top: 32px;", "Public Keys ({ctx.public_keys.read().len()})" }

            if ctx.public_keys.read().is_empty() {
                p { style: "color: #999;", "No public keys imported yet." }
            } else {
                for pk in ctx.public_keys.read().iter() {
                    PublicKeyCard { key: pk.clone() }
                }
            }
        }
    }
}

#[component]
fn KeyCard(keypair: KeyPair) -> Element {
    let ctx: AppContext = use_context();
    let fp = if keypair.fingerprint.len() > 16 {
        format!("{}...{}", &keypair.fingerprint[..8], &keypair.fingerprint[keypair.fingerprint.len()-8..])
    } else { keypair.fingerprint.clone() };

    rsx! {
        div {
            style: "background: #fafafa; border: 1px solid #e0e0e0; border-radius: 8px; padding: 16px; margin-bottom: 12px;",
            div { style: "display: flex; justify-content: space-between; align-items: start;",
                div {
                    h4 { style: "margin: 0 0 4px 0; color: #333;", "🔐 {keypair.name}" }
                    p { style: "margin: 0 0 8px 0; color: #666; font-size: 14px;", "✉️ {keypair.email}" }
                    p { style: "margin: 0; color: #999; font-size: 12px; font-family: monospace;", "Fingerprint: {fp}" }
                }
                div { style: "display: flex; gap: 6px;",
                    button {
                        onclick: move |_| {
                            let kp = keypair.clone();
                            let path = dirs::home_dir().unwrap_or_default().join(format!("keypair_{}.asc", kp.fingerprint));
                            let _ = CryptoService::export_keypair(&kp, path);
                        },
                        style: "padding: 6px 12px; background: #42a5f5; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 13px;",
                        "📤 Export"
                    }
                    button {
                        onclick: move |_| {
                            let id = keypair.id;
                            let ctx = ctx;
                            spawn(async move {
                                let db_arc = ctx.db.read().clone();
                                let db = db_arc.lock().await;
                                let _ = db.delete_keypair(id);
                                drop(db);
                                ctx.load_metadata().await;
                            });
                        },
                        style: "padding: 6px 12px; background: #ef5350; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 13px;",
                        "🗑️ Delete"
                    }
                }
            }
        }
    }
}

#[component]
fn PublicKeyCard(key: PublicKey) -> Element {
    let ctx: AppContext = use_context();
    let fp = if key.fingerprint.len() > 16 {
        format!("{}...{}", &key.fingerprint[..8], &key.fingerprint[key.fingerprint.len()-8..])
    } else { key.fingerprint.clone() };

    rsx! {
        div {
            style: "background: #fafafa; border: 1px solid #e0e0e0; border-radius: 8px; padding: 16px; margin-bottom: 12px;",
            div { style: "display: flex; justify-content: space-between; align-items: start;",
                div {
                    h4 { style: "margin: 0 0 4px 0; color: #333;", "🔑 {key.name}" }
                    p { style: "margin: 0 0 8px 0; color: #666; font-size: 14px;", "✉️ {key.email}" }
                    p { style: "margin: 0; color: #999; font-size: 12px; font-family: monospace;", "Fingerprint: {fp}" }
                }
                div { style: "display: flex; gap: 6px;",
                    button {
                        onclick: move |_| {
                            let k = key.clone();
                            let path = dirs::home_dir().unwrap_or_default().join(format!("pubkey_{}.asc", k.fingerprint));
                            let _ = CryptoService::export_public_key(&k, path);
                        },
                        style: "padding: 6px 12px; background: #42a5f5; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 13px;",
                        "📤 Export"
                    }
                    button {
                        onclick: move |_| {
                            let id = key.id;
                            let ctx = ctx;
                            spawn(async move {
                                let db_arc = ctx.db.read().clone();
                                let db = db_arc.lock().await;
                                let _ = db.delete_public_key(id);
                                drop(db);
                                ctx.load_metadata().await;
                            });
                        },
                        style: "padding: 6px 12px; background: #ef5350; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 13px;",
                        "🗑️ Delete"
                    }
                }
            }
        }
    }
}

#[component]
fn AccountsView() -> Element {
    let ctx: AppContext = use_context();
    let show_add = use_signal(|| false);
    let name = use_signal(String::new);
    let email = use_signal(String::new);
    let imap_server = use_signal(|| "imap.gmail.com".to_string());
    let imap_port = use_signal(|| 993);
    let smtp_server = use_signal(|| "smtp.gmail.com".to_string());
    let smtp_port = use_signal(|| 465);
    let username = use_signal(String::new);
    let password = use_signal(String::new);
    let passphrase = use_signal(String::new);

    rsx! {
        div {
            class: "accounts-view",
            style: "flex: 1; padding: 24px; background: white; overflow-y: auto;",

            div {
                style: "display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px;",
                h2 { style: "margin: 0; font-size: 20px; color: #333;", "📧 Email Accounts" }
                button {
                    onclick: move |_| show_add.set(true),
                    style: "padding: 10px 20px; background: #667eea; color: white; border: none; border-radius: 6px; cursor: pointer;",
                    "+ Add Account"
                }
            }

            if show_add() {
                div {
                    style: "background: #f5f5f5; padding: 20px; border-radius: 8px; margin-bottom: 24px;",
                    h3 { style: "margin-top: 0;", "Add New Account" }
                    div { style: "display: grid; grid-template-columns: 1fr 1fr; gap: 16px;",
                        div { label { "Display Name:" } input { value: "{name}", oninput: move |e| name.set(e.value()), style: "width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" } }
                        div { label { "Email:" } input { r#type: "email", value: "{email}", oninput: move |e| email.set(e.value()), style: "width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" } }
                        div { label { "IMAP Server:" } input { value: "{imap_server}", oninput: move |e| imap_server.set(e.value()), style: "width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" } }
                        div { label { "IMAP Port:" } input { r#type: "number", value: "{imap_port}", oninput: move |e| { if let Ok(v) = e.value().parse() { imap_port.set(v); } }, style: "width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" } }
                        div { label { "SMTP Server:" } input { value: "{smtp_server}", oninput: move |e| smtp_server.set(e.value()), style: "width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" } }
                        div { label { "SMTP Port:" } input { r#type: "number", value: "{smtp_port}", oninput: move |e| { if let Ok(v) = e.value().parse() { smtp_port.set(v); } }, style: "width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" } }
                        div { label { "Username:" } input { value: "{username}", oninput: move |e| username.set(e.value()), style: "width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" } }
                        div { label { "Password:" } input { r#type: "password", value: "{password}", oninput: move |e| password.set(e.value()), style: "width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" } }
                        div { style: "grid-column: span 2;", label { "Passphrase:" } input { r#type: "password", value: "{passphrase}", oninput: move |e| passphrase.set(e.value()), style: "width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" } }
                    }
                    div { style: "display: flex; gap: 8px; margin-top: 16px;",
                        button {
                            onclick: move |_| {
                                let n = name.read().clone();
                                let e_val = email.read().clone();
                                let imap = imap_server.read().clone();
                                let ip = *imap_port.read();
                                let smtp = smtp_server.read().clone();
                                let sp = *smtp_port.read();
                                let un = username.read().clone();
                                let pw = password.read().clone();
                                let pp = passphrase.read().clone();
                                let ctx = ctx;

                                spawn(async move {
                                    let salt = CryptoService::generate_salt();
                                    let key = CryptoService::derive_key_from_passphrase(&pp, &salt);
                                    let (enc_pw, nonce) = match CryptoService::encrypt_symmetric(&pw, &key) {
                                        Ok(v) => v,
                                        Err(err) => { ctx.error_message.set(Some(format!("Encryption failed: {}", err))); return; }
                                    };

                                    let account = MailAccount {
                                        id: Uuid::new_v4(),
                                        name: n,
                                        email: e_val.clone(),
                                        imap_server: imap,
                                        imap_port: ip,
                                        smtp_server: smtp,
                                        smtp_port: sp,
                                        username: if un.is_empty() { e_val } else { un },
                                        password_encrypted: enc_pw,
                                        password_nonce: nonce,
                                        created_at: chrono::Utc::now(),
                                    };

                                    let db_arc = ctx.db.read().clone();
                                    let db = db_arc.lock().await;
                                    let _ = db.save_account(&account);
                                    drop(db);
                                    ctx.load_metadata().await;
                                    name.set(String::new());
                                    email.set(String::new());
                                    username.set(String::new());
                                    password.set(String::new());
                                    passphrase.set(String::new());
                                    show_add.set(false);
                                });
                            },
                            style: "padding: 10px 20px; background: #4caf50; color: white; border: none; border-radius: 4px; cursor: pointer;",
                            "Save Account"
                        }
                        button { onclick: move |_| show_add.set(false), style: "padding: 10px 20px; background: #9e9e9e; color: white; border: none; border-radius: 4px; cursor: pointer;", "Cancel" }
                    }
                }
            }

            if ctx.accounts.read().is_empty() {
                div {
                    style: "text-align: center; padding: 40px; color: #999;",
                    p { style: "font-size: 48px; margin: 0;", "📭" }
                    p { "No email accounts configured yet." }
                }
            } else {
                for acc in ctx.accounts.read().iter() {
                    div {
                        key: "{acc.id}",
                        style: "background: #fafafa; border: 1px solid #e0e0e0; border-radius: 8px; padding: 16px; margin-bottom: 12px;",
                        div { style: "display: flex; justify-content: space-between; align-items: center;",
                            div {
                                h4 { style: "margin: 0 0 4px 0; color: #333;", "📧 {acc.name}" }
                                p { style: "margin: 0 0 4px 0; color: #666; font-size: 14px;", "✉️ {acc.email}" }
                                p { style: "margin: 0; color: #999; font-size: 12px;", "IMAP: {acc.imap_server}:{acc.imap_port} | SMTP: {acc.smtp_server}:{acc.smtp_port}" }
                            }
                            div { style: "display: flex; gap: 6px;",
                                button {
                                    onclick: move |_| {
                                        let account = acc.clone();
                                        let ctx = ctx;
                                        spawn(async move {
                                            ctx.is_loading.set(true);
                                            let mail_service = crate::mail::MailService::new(ctx.db.read().clone());
                                            match mail_service.fetch_emails(&account, &ctx.passphrase.read().clone(), MailFolder::Inbox).await {
                                                Ok(emails) => {
                                                    for email in emails {
                                                        if let Some(pub_key) = ctx.keypairs.read().first() {
                                                            let pk = PublicKey {
                                                                id: Uuid::new_v4(),
                                                                name: pub_key.name.clone(),
                                                                email: pub_key.email.clone(),
                                                                public_key_armored: pub_key.public_key_armored.clone(),
                                                                fingerprint: pub_key.fingerprint.clone(),
                                                                created_at: chrono::Utc::now(),
                                                            };
                                                            let _ = mail_service.save_encrypted_email(&email, &pk).await;
                                                        }
                                                    }
                                                    ctx.load_email_page().await;
                                                }
                                                Err(e) => ctx.error_message.set(Some(format!("Fetch failed: {}", e))),
                                            }
                                            ctx.is_loading.set(false);
                                        });
                                    },
                                    style: "padding: 6px 12px; background: #4caf50; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 13px;",
                                    "🔄 Fetch"
                                }
                                button {
                                    onclick: move |_| {
                                        let id = acc.id;
                                        let ctx = ctx;
                                        spawn(async move {
                                            let db_arc = ctx.db.read().clone();
                                            let db = db_arc.lock().await;
                                            let _ = db.delete_account(id);
                                            drop(db);
                                            ctx.load_metadata().await;
                                        });
                                    },
                                    style: "padding: 6px 12px; background: #ef5350; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 13px;",
                                    "🗑️ Delete"
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

#[component]
fn SettingsView() -> Element {
    let ctx: AppContext = use_context();

    rsx! {
        div {
            class: "settings-view",
            style: "flex: 1; padding: 24px; background: white; overflow-y: auto;",

            h2 { style: "margin: 0 0 24px 0; font-size: 20px; color: #333;", "⚙️ Settings" }

            div { style: "max-width: 600px;",
                div {
                    style: "background: #e3f2fd; padding: 16px; border-radius: 8px; margin-bottom: 24px;",
                    h3 { style: "margin: 0 0 8px 0; color: #1565c0;", "🔒 Security Information" }
                    p { style: "margin: 0 0 8px 0; font-size: 14px;", "All emails are encrypted before being stored locally." }
                    p { style: "margin: 0 0 8px 0; font-size: 14px;", "Your private keys are protected with your passphrase." }
                    p { style: "margin: 0; font-size: 14px;", "Never share your passphrase or private keys." }
                }

                div { style: "margin-bottom: 24px;",
                    h3 { style: "color: #333;", "Performance" }
                    p { style: "color: #666;", "Page size: {PAGE_SIZE} emails per page" }
                    p { style: "color: #666;", "Decryption: on-demand (only when you click an email)" }
                }

                div { style: "margin-bottom: 24px;",
                    h3 { style: "color: #333;", "About" }
                    p { style: "color: #666;", "SecureMail Client v0.2.0" }
                    p { style: "color: #666;", "Built with Dioxus, Rust, and RSA-4096 + AES-256-GCM encryption." }
                }

                button {
                    onclick: move |_| {
                        let ctx = ctx;
                        spawn(async move { ctx.load_metadata().await; });
                    },
                    style: "padding: 12px 24px; background: #667eea; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 15px;",
                    "🔄 Reload All Data"
                }
            }
        }
    }
}

#[component]
fn StatusBar() -> Element {
    let ctx: AppContext = use_context();
    let error = ctx.error_message.read().clone();
    let loading = *ctx.is_loading.read();
    let decrypting = *ctx.decrypting_email.read();
    let passphrase_empty = ctx.passphrase.read().is_empty();

    rsx! {
        div {
            class: "status-bar",
            style: "background: #fff; border-top: 1px solid #e0e0e0; padding: 8px 16px; display: flex; justify-content: space-between; align-items: center; font-size: 13px;",

            div {
                style: "display: flex; align-items: center; gap: 8px;",

                if loading {
                    span { "⏳ Loading..." }
                }

                if decrypting {
                    span { style: "color: #667eea;", "🔓 Decrypting..." }
                }

                if let Some(err) = error.as_ref() {
                    span { style: "color: #ef5350;", "⚠️ {err}" }
                    button {
                        onclick: move |_| ctx.error_message.set(None),
                        style: "padding: 2px 8px; background: transparent; border: 1px solid #ef5350; color: #ef5350; border-radius: 4px; cursor: pointer; font-size: 12px;",
                        "Dismiss"
                    }
                }
            }

            div {
                style: "color: #666;",
                if !passphrase_empty {
                    span { "🔓 Unlocked" }
                } else {
                    span { "🔒 Locked" }
                }
            }
        }
    }
}
