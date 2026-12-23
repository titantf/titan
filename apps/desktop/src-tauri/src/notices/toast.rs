//! Windows' side of the notifications (#1532): the toast itself, the name and
//! icon Windows shows it under, and taking it away again.
//!
//! Windows shows toasts only for an app it knows by an id. The key
//! `HKCU\Software\Classes\AppUserModelId\<id>` gives that id a name and an
//! icon; the uninstaller removes it. The portable launcher has an id of its
//! own and writes the key only while the player has the notifications on.

use tauri::AppHandle;

use crate::auth::DEEP_LINK_SCHEME;

/// The host of `titan-desktop://notice/<key>`, the link of a toast.
pub const LINK_HOST: &str = "notice";
/// Characters of a line; Windows shows about four lines of text.
const MAX_CHARS: usize = 400;
/// The bell's icon for a category it has no other for.
const OTHER: &str = "system";

macro_rules! icons {
    ($($name:literal),+ $(,)?) => {
        &[$(($name, include_bytes!(concat!("../../icons/notices/", $name, ".png")).as_slice())),+]
    };
}

/// The bell's icon and colour of each category, as a picture.
const ICONS: &[(&str, &[u8])] =
    icons!["activity", "casino", "forum", "items", "market", "store", "support", "system", "team", "trading"];

/// One notification as Windows shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Toast {
    /// Names it to Windows: a toast with the same key takes its place.
    pub key: String,
    pub category: String,
    pub title: String,
    pub body: String,
    /// Only new words for a toast that is up: no popup, no sound.
    pub silent: bool,
}

/// `titan-desktop://notice/<key>`: Windows starts the launcher with it, which
/// hands it to the one that runs. The key is random and works once, so a
/// website can do nothing with such a link.
pub fn link(key: &str) -> String {
    format!("{DEEP_LINK_SCHEME}://{LINK_HOST}/{key}")
}

/// The key of a toast's link; `None` for any other link.
pub fn link_key(url: &url::Url) -> Option<&str> {
    if url.scheme() != DEEP_LINK_SCHEME || url.host_str() != Some(LINK_HOST) {
        return None;
    }
    Some(url.path().trim_matches('/'))
}

/// The picture of a category.
pub fn icon_name(category: &str) -> &'static str {
    ICONS.iter().map(|(name, _)| *name).find(|name| *name == category).unwrap_or(OTHER)
}

/// Text for the toast's XML: shortened, without characters XML can't hold.
fn text(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for (at, c) in value.trim().chars().enumerate() {
        if at == MAX_CHARS {
            out.push('…');
            break;
        }
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            '\n' => out.push('\n'),
            c if c.is_control() || matches!(c, '\u{FFFE}' | '\u{FFFF}') => out.push(' '),
            c => out.push(c),
        }
    }
    out
}

/// The toast's XML. `icon` is a `file:///` address; `link` is opened by a
/// click, also from the Action Center.
pub fn xml(toast: &Toast, icon: Option<&str>, link: Option<&str>) -> String {
    let launch = link.map_or_else(String::new, |link| format!(r#" activationType="protocol" launch="{}""#, text(link)));
    let body = match text(&toast.body) {
        body if body.is_empty() => body,
        body => format!("<text>{body}</text>"),
    };
    let image = icon.map_or_else(String::new, |icon| {
        format!(r#"<image placement="appLogoOverride" src="{}"/>"#, text(icon))
    });
    let title = text(&toast.title);
    format!(
        r#"<toast{launch}><visual><binding template="ToastGeneric"><text>{title}</text>{body}{image}</binding></visual></toast>"#
    )
}

pub use platform::{allowed, clear, prepare, remove, retain, show, unregister, up};

#[cfg(windows)]
mod platform {
    use std::collections::{BTreeMap, HashSet};
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::{Mutex, MutexGuard, PoisonError};

    use windows::core::{IInspectable, Result, HSTRING};
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::TypedEventHandler;
    use windows::UI::Notifications::{
        NotificationSetting, ToastDismissalReason, ToastDismissedEventArgs, ToastNotification, ToastNotificationManager,
    };

    use super::{icon_name, link, xml, AppHandle, Toast, ICONS};
    use crate::portable;

    /// The app id of the installer's Start menu entry (`identifier` in
    /// tauri.conf.json), and one of its own for the portable launcher.
    const INSTALLED_ID: &str = "tf.titan.desktop";
    const PORTABLE_ID: &str = "tf.titan.desktop.portable";
    const GROUP: &str = "titan-notices";
    const APP_ICON: &[u8] = include_bytes!("../../icons/128x128.png");
    const APP_ICON_NAME: &str = "titan.png";

    /// The toasts that are up: a click or a close reaches the launcher only
    /// while the object lives. With the number of the show, so a late event of
    /// a toast that was replaced counts for nothing.
    static LIVE: Mutex<BTreeMap<String, (u64, ToastNotification)>> = Mutex::new(BTreeMap::new());
    static SHOWS: AtomicU64 = AtomicU64::new(0);

    fn live() -> MutexGuard<'static, BTreeMap<String, (u64, ToastNotification)>> {
        LIVE.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn app_id() -> &'static str {
        if portable::is_portable() {
            PORTABLE_ID
        } else {
            INSTALLED_ID
        }
    }

    fn key_path() -> String {
        format!(r"Software\Classes\AppUserModelId\{}", app_id())
    }

    fn icon_dir(app: &AppHandle) -> Option<PathBuf> {
        portable::data_dir(app).ok().map(|dir| dir.join("notices"))
    }

    /// Before the first toast: name and icon for Windows, the pictures, and
    /// nothing left of the last run (whose clicks would lead nowhere).
    pub fn prepare(app: &AppHandle) {
        if let Err(e) = register(app) {
            log::warn!("notifications: cannot register with Windows: {e}");
        }
        clear();
    }

    fn register(app: &AppHandle) -> std::io::Result<()> {
        let key = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER);
        let (key, _) = key.create_subkey(key_path())?;
        key.set_value("DisplayName", &"Titan Launcher")?;
        let Some(dir) = icon_dir(app) else { return Ok(()) };
        std::fs::create_dir_all(&dir)?;
        for (name, bytes) in ICONS {
            std::fs::write(dir.join(format!("{name}.png")), bytes)?;
        }
        let icon = dir.join(APP_ICON_NAME);
        std::fs::write(&icon, APP_ICON)?;
        key.set_value("IconUri", &icon.as_os_str())
    }

    /// The portable launcher's switch is off: nothing stays on the PC.
    pub fn unregister(app: &AppHandle) {
        clear();
        let classes = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER);
        let gone = classes.delete_subkey_all(key_path());
        if let Err(e) = gone.or_else(not_there) {
            log::warn!("notifications: cannot remove the registration: {e}");
        }
        let pictures = icon_dir(app).map_or(Ok(()), std::fs::remove_dir_all);
        if let Err(e) = pictures.or_else(not_there) {
            log::warn!("notifications: cannot remove the pictures: {e}");
        }
    }

    fn not_there(e: std::io::Error) -> std::io::Result<()> {
        if e.kind() == std::io::ErrorKind::NotFound {
            Ok(())
        } else {
            Err(e)
        }
    }

    /// Whether Windows lets the launcher show notifications. An app Windows
    /// has not seen yet has no answer: that is a yes.
    pub fn allowed() -> bool {
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id()))
            .and_then(|notifier| notifier.Setting())
            .map_or(true, |setting| setting == NotificationSetting::Enabled)
    }

    /// Shows the toast, in place of the one with the same key.
    pub fn show(app: &AppHandle, toast: &Toast, with_link: bool) -> Result<()> {
        let icon = icon_dir(app)
            .map(|dir| dir.join(format!("{}.png", icon_name(&toast.category))))
            .and_then(|path| url::Url::from_file_path(path).ok());
        let link = with_link.then(|| link(&toast.key));
        let document = XmlDocument::new()?;
        document.LoadXml(&HSTRING::from(xml(toast, icon.as_ref().map(url::Url::as_str), link.as_deref())))?;
        let note = ToastNotification::CreateToastNotification(&document)?;
        note.SetTag(&HSTRING::from(toast.key.as_str()))?;
        note.SetGroup(&HSTRING::from(GROUP))?;
        note.SetSuppressPopup(toast.silent)?;
        // The next start of the PC has no launcher behind it.
        if let Err(e) = note.SetExpiresOnReboot(true) {
            log::debug!("notifications: this Windows keeps them after a restart: {e}");
        }

        let serial = SHOWS.fetch_add(1, Ordering::Relaxed);
        let (handle, key) = (app.clone(), toast.key.clone());
        note.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(move |_, _| {
            super::super::clicked(&handle, &key);
            Ok(())
        }))?;
        let (handle, key) = (app.clone(), toast.key.clone());
        note.Dismissed(&TypedEventHandler::<ToastNotification, ToastDismissedEventArgs>::new(move |_, args| {
            // Timed out: it waits in the Action Center.
            if args.ok()?.Reason()? == ToastDismissalReason::UserCanceled && drop_show(&key, serial) {
                super::super::closed(&handle, &key);
            }
            Ok(())
        }))?;
        let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id()))?;
        live().insert(toast.key.clone(), (serial, note.clone()));
        notifier.Show(&note).inspect_err(|_| {
            drop_show(&toast.key, serial);
        })
    }

    /// Lets go of a toast if `serial` is still the one that is up.
    fn drop_show(key: &str, serial: u64) -> bool {
        let mut live = live();
        let current = live.get(key).is_some_and(|(shown, _)| *shown == serial);
        if current {
            live.remove(key);
        }
        current
    }

    /// Takes a toast off the screen and out of the Action Center.
    pub fn remove(key: &str) {
        live().remove(key);
        let gone = ToastNotificationManager::History().and_then(|history| {
            history.RemoveGroupedTagWithId(&HSTRING::from(key), &HSTRING::from(GROUP), &HSTRING::from(app_id()))
        });
        if let Err(e) = gone {
            log::debug!("notifications: cannot take one away: {e}");
        }
    }

    /// Takes all of them away.
    pub fn clear() {
        live().clear();
        let gone =
            ToastNotificationManager::History().and_then(|history| history.ClearWithId(&HSTRING::from(app_id())));
        if let Err(e) = gone {
            log::debug!("notifications: cannot take them away: {e}");
        }
    }

    /// The keys of the toasts on screen and in the Action Center; `None` when
    /// Windows doesn't say.
    pub fn up() -> Option<HashSet<String>> {
        let list = ToastNotificationManager::History()
            .and_then(|history| history.GetHistoryWithId(&HSTRING::from(app_id())))
            .ok()?;
        let mut keys = HashSet::new();
        for at in 0..list.Size().ok()? {
            keys.insert(list.GetAt(at).and_then(|note| note.Tag()).ok()?.to_string());
        }
        Some(keys)
    }

    /// Lets go of the toasts nobody waits for any more.
    pub fn retain(wanted: impl Fn(&str) -> bool) {
        live().retain(|key, _| wanted(key));
    }
}

/// macOS and Linux: titan.tf notifications stay in the bell.
#[cfg(not(windows))]
mod platform {
    use std::collections::HashSet;

    use super::{AppHandle, Toast};

    pub fn prepare(_app: &AppHandle) {}

    pub fn unregister(_app: &AppHandle) {}

    pub fn allowed() -> bool {
        false
    }

    pub fn show(_app: &AppHandle, _toast: &Toast, _with_link: bool) -> std::io::Result<()> {
        Err(std::io::ErrorKind::Unsupported.into())
    }

    pub fn remove(_key: &str) {}

    pub fn clear() {}

    pub fn up() -> Option<HashSet<String>> {
        None
    }

    pub fn retain(_wanted: impl Fn(&str) -> bool) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    fn toast(title: &str, body: &str) -> Toast {
        Toast {
            key: "k1".into(),
            category: "trading".into(),
            title: title.into(),
            body: body.into(),
            silent: false,
        }
    }

    #[test]
    fn the_words_are_shown_as_they_are_and_never_as_markup() {
        let out = xml(&toast("A & <b>\"B\"</b>", "it's\u{0} 1 > 0"), Some("file:///C:/a%20b/trading.png"), Some(&link("k1")));
        assert_eq!(
            out,
            concat!(
                r#"<toast activationType="protocol" launch="titan-desktop://notice/k1"><visual><binding template="ToastGeneric">"#,
                "<text>A &amp; &lt;b&gt;&quot;B&quot;&lt;/b&gt;</text><text>it&apos;s  1 &gt; 0</text>",
                r#"<image placement="appLogoOverride" src="file:///C:/a%20b/trading.png"/></binding></visual></toast>"#,
            )
        );
    }

    #[test]
    fn a_line_without_text_is_left_out() {
        let out = xml(&toast("Title", "  "), None, None);
        assert_eq!(out, r#"<toast><visual><binding template="ToastGeneric"><text>Title</text></binding></visual></toast>"#);
    }

    #[test]
    fn long_text_is_cut() {
        assert_eq!(text(&"é".repeat(MAX_CHARS)).chars().count(), MAX_CHARS);
        let cut = text(&"é".repeat(MAX_CHARS + 50));
        assert_eq!(cut.chars().count(), MAX_CHARS + 1);
        assert!(cut.ends_with('…'));
    }

    #[test]
    fn every_category_of_the_bell_has_its_picture() {
        assert_eq!(icon_name("casino"), "casino");
        assert_eq!(icon_name("something-new"), OTHER);
        assert!(ICONS.iter().any(|(name, _)| *name == OTHER));
        for (name, bytes) in ICONS {
            assert!(bytes.starts_with(b"\x89PNG"), "{name}");
        }
    }

    #[test]
    fn only_a_toast_link_has_a_key() {
        let key = |link: &str| link_key(&url::Url::parse(link).expect("url")).map(str::to_owned);
        assert_eq!(key(&link("0b1c-2d")).as_deref(), Some("0b1c-2d"));
        assert_eq!(key("titan-desktop://notice/0b1c-2d/").as_deref(), Some("0b1c-2d"));
        assert_eq!(key("titan-desktop://auth?code=1"), None);
        assert_eq!(key("https://notice/0b1c-2d"), None);
    }
}
