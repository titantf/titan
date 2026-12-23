//! System tray: open window, quick connect to favorites, launch TF2, quit.

use tauri::menu::{Menu, MenuBuilder, MenuItem, PredefinedMenuItem, SubmenuBuilder};
use tauri::image::Image;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime};

use std::sync::Mutex;

use crate::join;
use crate::launcher::validate_address;
use crate::settings::FavoriteServer;
use crate::state::AppState;

const TRAY_ID: &str = "main";
const CONNECT_PREFIX: &str = "connect:";

/// The tray icon (#1196): the sword drawn pixel by pixel for each size the
/// notification area uses (16 px at 100 % display scale, 20, 24, 32, 40, 48
/// and 64 at 400 %), on a clear background with a faint halo. Handing Windows
/// the exact size keeps it sharp; a bigger picture shrunk to fit blurs. A
/// white sword for a dark taskbar, an ink one for a light taskbar. Made by
/// scripts/installer-art/tray.mjs.
const TRAY_ON_DARK: &[u8] = include_bytes!("../icons/tray-on-dark.ico");
const TRAY_ON_LIGHT: &[u8] = include_bytes!("../icons/tray-on-light.ico");

/// The icon last handed to the tray: (light taskbar, size).
static SHOWN: Mutex<Option<(bool, u32)>> = Mutex::new(None);

/// The PNG frames of an .ico file with their sizes, smallest first.
pub fn ico_frames(ico: &[u8]) -> Vec<(u32, &[u8])> {
    let word = |at: usize| ico.get(at..at + 2).map(|b| u16::from_le_bytes([b[0], b[1]]));
    let long = |at: usize| ico.get(at..at + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    let (Some(0), Some(1), Some(count)) = (word(0), word(2), word(4)) else { return Vec::new() };
    let mut frames: Vec<(u32, &[u8])> = (0..usize::from(count))
        .filter_map(|i| {
            let entry = 6 + i * 16;
            let size = match *ico.get(entry)? {
                0 => 256,
                n => u32::from(n),
            };
            let (len, offset) = (long(entry + 8)?, long(entry + 12)?);
            let data = ico.get(offset..offset.checked_add(len)?)?;
            data.starts_with(b"\x89PNG").then_some((size, data))
        })
        .collect();
    frames.sort_by_key(|(size, _)| *size);
    frames
}

/// The smallest frame at least `wanted` pixels wide, else the largest.
pub fn pick_frame<'a>(frames: &[(u32, &'a [u8])], wanted: u32) -> Option<(u32, &'a [u8])> {
    frames.iter().find(|(size, _)| *size >= wanted).or(frames.last()).copied()
}

/// Whether the taskbar is light (Windows' "default app mode" for the system).
fn light_taskbar() -> bool {
    #[cfg(windows)]
    {
        winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
            .open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize")
            .and_then(|key| key.get_value::<u32, _>("SystemUsesLightTheme"))
            .is_ok_and(|light| light != 0)
    }
    #[cfg(not(windows))]
    false
}

/// The tray picture for the main display's scale and the taskbar's theme.
fn tray_icon<R: Runtime>(app: &AppHandle<R>) -> Option<((bool, u32), Image<'static>)> {
    let scale = app
        .primary_monitor()
        .ok()
        .flatten()
        .map_or(1.0, |monitor| monitor.scale_factor());
    let wanted = (16.0 * scale).round() as u32;
    let light = light_taskbar();
    let frames = ico_frames(if light { TRAY_ON_LIGHT } else { TRAY_ON_DARK });
    let (size, bytes) = pick_frame(&frames, wanted)?;
    Some(((light, size), Image::from_bytes(bytes).ok()?.to_owned()))
}

/// Follows a change of taskbar theme or display scale (`unload` calls it).
pub fn sync_icon<R: Runtime>(app: &AppHandle<R>) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    let Some((key, icon)) = tray_icon(app) else { return };
    let mut shown = SHOWN.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if *shown == Some(key) {
        return;
    }
    match tray.set_icon(Some(icon)) {
        Ok(()) => *shown = Some(key),
        Err(e) => log::warn!("tray icon update failed: {e}"),
    }
}

/// Shows the main window, opening it again if it was let go (`unload`).
pub fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    crate::unload::open(app);
}

/// Favourites the tray can dial (at most 15). One saved under a name instead
/// of an address is left out until the server list repairs it.
fn quick_connect(favorites: &[FavoriteServer]) -> Vec<&FavoriteServer> {
    favorites
        .iter()
        .filter(|f| validate_address(&f.address).is_ok())
        .take(15)
        .collect()
}

fn build_menu<R: Runtime>(app: &AppHandle<R>, favorites: &[FavoriteServer]) -> tauri::Result<Menu<R>> {
    let mut quick = SubmenuBuilder::new(app, "Quick connect");
    let favorites = quick_connect(favorites);
    if favorites.is_empty() {
        quick = quick.item(&MenuItem::with_id(app, "none", "No favorites yet", false, None::<&str>)?);
    } else {
        for fav in favorites {
            let label = if fav.name.is_empty() { fav.address.clone() } else { format!("{} — {}", fav.name, fav.address) };
            quick = quick.item(&MenuItem::with_id(
                app,
                format!("{CONNECT_PREFIX}{}", fav.address),
                label,
                true,
                None::<&str>,
            )?);
        }
    }
    MenuBuilder::new(app)
        .item(&MenuItem::with_id(app, "open", "Open Titan Launcher", true, None::<&str>)?)
        .item(&quick.build()?)
        .item(&MenuItem::with_id(app, "launch", "Play TF2", true, None::<&str>)?)
        .item(&PredefinedMenuItem::separator(app)?)
        .item(&MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?)
        .build()
}

pub fn init(app: &AppHandle, favorites: &[FavoriteServer]) -> tauri::Result<()> {
    let menu = build_menu(app, favorites)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Titan Launcher")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if let Some(address) = id.strip_prefix(CONNECT_PREFIX) {
                let (app, address) = (app.clone(), address.to_owned());
                tauri::async_runtime::spawn(async move {
                    let state = app.state::<AppState>();
                    if let Err(e) = join::connect(&app, &state, &address, join::Place::Tray).await {
                        join::tell(&app, &e.friendly());
                    }
                });
                return;
            }
            match id {
                "open" => show_main_window(app),
                "launch" => {
                    let app = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let state = app.state::<AppState>();
                        if let Err(e) = join::launch(&app, &state, join::Place::Tray).await {
                            join::tell(&app, &e.friendly());
                        }
                    });
                }
                "quit" => app.exit(0),
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });
    if let Some((key, icon)) = tray_icon(app) {
        builder = builder.icon(icon);
        *SHOWN.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(key);
    } else if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Rebuilds the menu after favorites change.
pub fn refresh(app: &AppHandle, favorites: &[FavoriteServer]) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    match build_menu(app, favorites) {
        Ok(menu) => {
            if let Err(e) = tray.set_menu(Some(menu)) {
                log::warn!("tray menu update failed: {e}");
            }
        }
        Err(e) => log::warn!("tray menu build failed: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quick_connect_leaves_out_names_saved_as_addresses() {
        let fav = |address: &str| FavoriteServer {
            address: address.into(),
            name: "x".into(),
            server_id: String::new(),
        };
        let list = vec![fav("titan.tf HK | MvM"), fav("20.205.106.123:27015")];
        let quick = quick_connect(&list);
        assert_eq!(quick.len(), 1);
        assert_eq!(quick[0].address, "20.205.106.123:27015");
        let many: Vec<_> = (1..=20).map(|i| fav(&format!("1.2.3.{i}:27015"))).collect();
        assert_eq!(quick_connect(&many).len(), 15);
    }

    #[test]
    fn both_tray_icons_carry_every_size() {
        for ico in [TRAY_ON_DARK, TRAY_ON_LIGHT] {
            let sizes: Vec<u32> = ico_frames(ico).iter().map(|(size, _)| *size).collect();
            assert_eq!(sizes, [16, 20, 24, 32, 40, 48, 64]);
            for (size, png) in ico_frames(ico) {
                let image = Image::from_bytes(png).expect("frame decodes");
                assert_eq!((image.width(), image.height()), (size, size));
            }
        }
    }

    #[test]
    fn the_frame_follows_the_display_scale() {
        let frames = ico_frames(TRAY_ON_DARK);
        let pick = |wanted| pick_frame(&frames, wanted).map(|(size, _)| size);
        assert_eq!(pick(16), Some(16));
        assert_eq!(pick(20), Some(20));
        assert_eq!(pick(28), Some(32));
        assert_eq!(pick(40), Some(40));
        assert_eq!(pick(200), Some(64));
        assert!(ico_frames(b"not an icon").is_empty());
    }
}
