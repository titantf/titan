//! What the launcher's own right-click menu (src/components/context-menu.tsx)
//! needs from the system: opening a link in the browser, and the web
//! inspector in development builds.

use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, AppResult};

/// The link as a URL when it is an http(s) web page; anything else (`file:`,
/// `javascript:`, custom schemes) is refused.
pub fn web_url(link: &str) -> AppResult<url::Url> {
    let url = url::Url::parse(link).map_err(|_| AppError::invalid("not a web link"))?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none_or(str::is_empty) {
        return Err(AppError::invalid("not a web link"));
    }
    Ok(url)
}

/// "Open in browser" on a link: the system browser, http(s) only.
#[tauri::command]
pub async fn open_link(app: AppHandle, url: String) -> AppResult<()> {
    let url = web_url(&url)?;
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|e| AppError::invalid(e.to_string()))
}

/// "Inspect": the web inspector. Only development builds have one; release
/// builds don't offer the row and refuse the call.
#[tauri::command]
pub fn open_devtools(window: WebviewWindow) -> AppResult<()> {
    #[cfg(debug_assertions)]
    {
        window.open_devtools();
        Ok(())
    }
    #[cfg(not(debug_assertions))]
    {
        let _ = window;
        Err(AppError::invalid("the inspector is only in development builds"))
    }
}

#[cfg(test)]
mod tests {
    use super::web_url;

    #[test]
    fn opens_only_web_links() {
        assert!(web_url("https://titan.tf/servers").is_ok());
        assert!(web_url("http://example.com").is_ok());
        assert!(web_url("file:///C:/Windows/system32/calc.exe").is_err());
        assert!(web_url("javascript:alert(1)").is_err());
        assert!(web_url("steam://connect/1.2.3.4").is_err());
        assert!(web_url("not a url").is_err());
    }
}
