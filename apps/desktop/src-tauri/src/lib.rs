//! Titan Launcher — TF2 custom content manager for titan.tf.
//!
//! Modules:
//! - `steam`    Steam + library discovery, VDF parser
//! - `tf2`      TF2 install validation / folders
//! - `content`  Titan content packs (manifest diffing, downloads, atomic installs)
//! - `custom`   `tf/custom` manager (types, conflicts, enable/disable, backups)
//! - `game_settings` TF2's settings from Downloads, in a config of the launcher's (#844)
//! - `launcher` server list, steam:// links
//! - `join`     joining a server and starting TF2, logged step by step (#1457)
//! - `ping`     A2S ping to each server from this PC (#942)
//! - `current_game` the server TF2 is on, also when it isn't ours (#1319)
//! - `favorites` saved favourite servers, repaired from the server list
//! - `favorite_sync` the same favourites on the signed-in titan.tf account
//! - `account_settings` theme, auto-update and launch options on that account
//! - `live`     live update stream (`GET /api/live`) handed to the webview
//! - `auth`     Sign in with Steam via deep link, session in the OS keyring
//! - `age`      the "16 or older" question titan.tf asks a new account
//! - `account`  notifications, signed-in devices, site links
//! - `notices`  Windows notifications for what is new in the bell (#1532)
//! - `offline`  whether titan.tf can be reached, and what to show while not (#1380)
//! - `friendly` the plain sentence people read for every error (#1380)
//! - `chat`     Titan chat (channels, messages, send)
//! - `site_api` the site's API for pages drawn with its components (the feed)
//! - `site_upload` a picture for a group or a post, sent to the site
//! - `site_view` titan.tf pages inside the window (profiles)
//! - `uninstall` takes Titan's packs out of TF2 after an uninstall (#3289)
//! - `portable` the portable launcher: data next to the exe (#961)
//! - `mac_name` macOS: the app folder takes the new name after an update
//! - `window_chrome` caption that blends into the app (Orchard's approach)
//! - `rest`     pages stop drawing while the window is hidden or minimized (#1101)
//! - `unload`   the window and its webview go while in the tray or playing (#1101)
//! - `low_priority` hashing and unpacking below normal priority (#1101)
//! - `upload_test` the upload speed test on Downloads, only on a click (#1928)
//! - `tray`, `updater`, `settings`, `commands` (settings / detection / app info)

pub mod account;
pub mod account_settings;
pub mod age;
pub mod api;
pub mod auth;
pub mod chat;
pub mod commands;
pub mod content;
pub mod current_game;
pub mod custom;
pub mod error;
pub mod favorite_sync;
pub mod favorites;
mod friendly;
pub mod front;
pub mod fsutil;
pub mod game_settings;
pub mod idle;
pub mod join;
pub mod key_price;
pub mod launcher;
pub mod live;
pub mod live_events;
pub mod low_priority;
pub mod mac_name;
pub mod menu;
pub mod nav_layout;
pub mod notices;
pub mod offline;
pub mod ping;
pub mod play;
pub mod portable;
pub mod rest;
pub mod settings;
pub mod site_api;
pub mod site_upload;
pub mod site_view;
pub mod state;
pub mod steam;
pub mod tf2;
pub mod tray;
pub mod uninstall;
pub mod unload;
pub mod updater;
pub mod upload_test;
pub mod window_chrome;

use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

use crate::settings::Settings;
use crate::state::AppState;

fn log_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri_plugin_log::Builder::new()
        .targets([
            Target::new(TargetKind::Stdout),
            Target::new(match portable::folder(portable::Folder::Logs) {
                Some(path) => TargetKind::Folder { path, file_name: None },
                None => TargetKind::LogDir { file_name: None },
            }),
        ])
        .level(if cfg!(debug_assertions) {
            log::LevelFilter::Debug
        } else {
            log::LevelFilter::Info
        })
        // Chatty dependencies.
        .level_for("reqwest", log::LevelFilter::Warn)
        .level_for("hyper_util", log::LevelFilter::Warn)
        .level_for("zbus", log::LevelFilter::Warn)
        .level_for("keyring_core", log::LevelFilter::Info)
        .max_file_size(5_000_000)
        .rotation_strategy(RotationStrategy::KeepOne)
        .build()
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let settings_path = portable::config_dir(app.handle())?.join("settings.json");
    let settings = tauri::async_runtime::block_on(Settings::load(&settings_path));
    let favorites = settings.favorites.clone();
    let site = settings.site_origin();
    let link_handler = settings.link_handler;
    app.manage(AppState::new(settings, settings_path)?);
    app.manage(live::LiveSlot::default());
    app.manage(chat::ChatStreamSlot::default());
    app.manage(updater::UpdaterSlot::default());
    app.manage(rest::Rest::default());
    app.manage(unload::Unload::default());
    app.manage(content::queue::Queue::default());
    app.manage(custom::built_hud::Slot::default());
    app.manage(notices::Notices::default());

    tray::init(app.handle(), &favorites)?;
    match window_chrome::main_window(app.handle()) {
        Some(window) => {
            window_chrome::init(&window);
        }
        None => {
            app.manage(window_chrome::ChromeSlot(window_chrome::CaptionMode::Native));
        }
    }

    // Deep links: register the scheme at runtime on Windows/Linux (needed in
    // dev and for AppImage); macOS registers via the bundle's Info.plist. A
    // portable launcher only when the player turned it on (#961).
    portable::sync_link(app.handle(), link_handler);
    let handle = app.handle().clone();
    app.deep_link()
        .on_open_url(move |event| auth::handle_deep_links(&handle, event.urls()));
    let launch_urls = match app.deep_link().get_current() {
        Ok(urls) => urls.unwrap_or_default(),
        Err(e) => {
            log::warn!("cannot read launch deep link: {e}");
            Vec::new()
        }
    };

    // Session from the OS keyring (off the main thread); the launch deep
    // link is handled only after it, so a restore can't undo a sign-in.
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let state = handle.state::<AppState>();
        let readable = auth::restore_session(&state).await;
        let signed_in = state.session.read().await.is_some();
        if !(readable || signed_in) {
            auth::failed::session_unreadable(&handle);
        }
        let _ = handle.emit(auth::EVENT_AUTH_CHANGED, signed_in);
        favorite_sync::spawn(&handle, true);
        account_settings::spawn_first(&handle);
        if !launch_urls.is_empty() {
            auth::handle_deep_links(&handle, launch_urls);
        }
    });
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let state = handle.state::<AppState>();
        custom::huds::recover(&state).await;
        custom::backup::drop_cut_off(&state).await;
    });
    updater::spawn_background_checks(app.handle());
    content::queue::spawn_auto_update(app.handle());
    content::queue::spawn_report(app.handle());
    content::shared::spawn_join(app.handle());
    idle::borrow::resume(app.handle());
    unload::spawn_watch(app.handle());
    offline::spawn_watch(app.handle());
    notices::spawn(app.handle());
    let mode = if portable::is_portable() { ", portable" } else { "" };
    log::info!("Titan Launcher {} started (site {site}{mode})", app.package_info().version);
    Ok(())
}

/// The last things before the launcher is gone. An update has to call this
/// itself: the plugin starts the installer and ends the process, and
/// `restart` on the main thread does the same, both without `RunEvent::Exit`.
pub(crate) fn leave(app: &tauri::AppHandle) {
    // Nobody is left to answer a click (#1532).
    notices::stop(app);
    // titan.tf gets the player's moves back (#1691), TF2 its speed and the
    // player's screen size (#1593).
    idle::quit(app);
}

pub fn run() {
    if uninstall::asked() {
        return;
    }
    if mac_name::moved_to_new_name() {
        return;
    }
    // Portable (#961): its folders, WebView2's profile and the check that
    // WebView2 is there, before anything opens a file or a window.
    if !portable::prepare() {
        return;
    }
    let mut context = tauri::generate_context!();
    // Before the builder: the updater plugin reads its install mode at start.
    updater::configure(&mut context);
    portable::configure(&mut context);
    let mut builder = tauri::Builder::default();
    #[cfg(desktop)]
    {
        // Must be first: a second launch (e.g. from a deep link) focuses this
        // instance; the deep-link feature forwards the URL to `on_open_url`.
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
                tray::show_main_window(app);
            }))
            .plugin(tauri_plugin_updater::Builder::new().build());
    }
    let app = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(log_plugin())
        // Its click script would catch links on titan.tf pages, which may not
        // call it; they go through `site_view` instead.
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .setup(setup)
        .on_window_event(|window, event| {
            // Back from the website: its stars and settings show here.
            if let WindowEvent::Focused(true) = event {
                favorite_sync::spawn(window.app_handle(), false);
                account_settings::spawn(window.app_handle(), false);
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                let to_tray = state
                    .settings
                    .try_read()
                    .map(|s| s.close_to_tray)
                    .unwrap_or(settings::DEFAULT_CLOSE_TO_TRAY);
                if to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            // Hidden to the tray, minimized, shown or restored (#1101).
            if matches!(event, WindowEvent::Resized(_) | WindowEvent::Focused(_) | WindowEvent::CloseRequested { .. }) {
                rest::sync(window);
                unload::window_changed(window);
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::update_settings,
            account_settings::settings_ready,
            commands::detect_game,
            commands::validate_tf2_path,
            commands::app_info,
            commands::open_logs_dir,
            commands::quit_app,
            commands::report_client_error,
            content::list_content_packs,
            content::install_content_pack,
            content::queue::enqueue_installs,
            content::queue::drop_installs,
            content::queue::install_queue,
            content::queue::content_progress,
            upload_test::test_upload_speed,
            content::verify_content_pack,
            content::uninstall_content_pack,
            content::files::list_pack_files,
            content::mods::list_mod_conflicts,
            content::mods::gamebanana::gamebanana_categories,
            content::mods::gamebanana::gamebanana_browse,
            content::mods::gamebanana::gamebanana_mod,
            content::mods::gamebanana::gamebanana_install,
            content::mods::gamebanana::gamebanana_discard,
            content::mods::gamebanana::gamebanana_updates,
            content::mods::gamebanana::sounds::gamebanana_sounds,
            content::mods::gamebanana::sounds::gamebanana_sound_use,
            content::mods::gamebanana::sounds::gamebanana_sound_discard,
            content::mods::gamebanana::sounds::gamebanana_sound_sample,
            content::mods::gamebanana::sounds::gamebanana_sounds_in_use,
            content::mods::gamebanana::sounds::gamebanana_sound_remove,
            content::cancel::cancel_content_operation,
            content::cancel::cancel_all_content_operations,
            custom::list_custom_entries,
            custom::files::list_custom_entry_files,
            custom::set_custom_entry_enabled,
            custom::delete_custom_entry,
            custom::open_custom_folder,
            custom::huds::list_huds,
            custom::huds::tf2_running,
            custom::huds::use_hud,
            custom::huds::park_hud,
            custom::huds::save_hud_file,
            custom::built_hud::install_built_hud,
            custom::built_hud::save_built_hud,
            custom::built_hud::save_hud_layout,
            custom::built_hud::read_built_hud,
            custom::built_hud::tf2_hud_fonts,
            content::pictures::open_pictures_folder,
            custom::backup::backup_custom_folder,
            custom::backup::restore_custom_backup,
            custom::backup::list_backups,
            custom::legacy::scan_legacy_content,
            custom::legacy::cleanup::remove_legacy_content,
            custom::legacy::cleanup::restore_legacy_content,
            offline::connection_status,
            launcher::list_servers,
            live_events::live_events,
            key_price::key_price,
            live::live_stream,
            live::live_close,
            launcher::connect_server,
            ping::ping_servers,
            current_game::current_game,
            launcher::launch_tf2,
            game_settings::get_game_settings,
            game_settings::set_game_setting,
            game_settings::reset_game_settings,
            play::tf2_state,
            play::stop_tf2,
            idle::start_idle,
            launcher::toggle_favorite,
            auth::start_sign_in,
            auth::cancel_sign_in,
            auth::failed::take_sign_in_error,
            auth::get_account,
            age::answer_age,
            account::get_notifications,
            auth::sign_out,
            account::mark_notifications_read,
            account::list_sessions,
            account::revoke_session,
            account::revoke_other_sessions,
            account::open_site,
            menu::open_link,
            menu::open_devtools,
            site_view::site_view_open,
            site_view::site_view_place,
            site_view::site_view_theme,
            site_view::site_view_back,
            site_view::site_view_reload,
            site_view::site_view_browser,
            site_view::site_view_close,
            site_view::site_reachable,
            site_api::site_api,
            site_upload::site_upload,
            nav_layout::get_nav_layout,
            nav_layout::save_nav_layout,
            notices::take_notice_page,
            notices::settings::get_notice_settings,
            notices::settings::save_notice_settings,
            chat::chat_channels,
            chat::chat_open,
            chat::chat_messages,
            chat::chat_send,
            chat::chat_delete,
            chat::chat_stream,
            chat::chat_stream_close,
            window_chrome::window_chrome,
            window_chrome::set_window_chrome,
            window_chrome::snap_layouts,
            unload::save_view,
            unload::keep_window,
            front::window_in_front,
            updater::update_status,
            updater::check_for_update,
            updater::dismiss_update,
            updater::install_update,
        ])
        .build(context);
    let app = match app {
        Ok(app) => app,
        Err(e) => {
            eprintln!("Titan Launcher failed to start: {e}");
            std::process::exit(1);
        }
    };
    app.run(|_app, _event| {
        // The window was let go on purpose (#1101): the tray keeps the app.
        if let tauri::RunEvent::ExitRequested { code: None, api, .. } = &_event {
            if _app.state::<unload::Unload>().keeps_running() {
                api.prevent_exit();
            }
        }
        if let tauri::RunEvent::Exit = &_event {
            leave(_app);
        }
        // macOS: clicking the Dock icon brings back a window hidden to the tray.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            tray::show_main_window(_app);
        }
    });
}
