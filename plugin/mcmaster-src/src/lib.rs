//! The McMaster-Carr button on SolidCraft's Insert tab. A plugin can't start a program, so it asks the
//! McMaster for SolidCraft app, which runs in the background, to show its window: it writes
//! `open-request.json` into the McMaster folder, which the app watches. The app keeps `app.json` there
//! fresh while it runs, so a click with the app closed says so instead of doing nothing.

/// The folder grant: the McMaster parts folder, chosen when the plugin is installed.
pub const GRANT: &str = "mcmaster";
pub const APP_FILE: &str = "app.json";
pub const REQUEST_FILE: &str = "open-request.json";
/// The app writes its heartbeat every 30 s; twice that and more is missed.
pub const STALE_AFTER_S: u64 = 120;

pub const NOT_RUNNING: &str = "McMaster for SolidCraft isn't running. Needs the free McMaster for SolidCraft app (Windows, macOS, \
     Linux): https://github.com/luwi8011/solidcraft-mcmaster/releases/latest. If it is installed, start it once from the Start menu, \
     the Applications folder or the app menu (it then starts at login and waits in the tray or menu bar), and check that this \
     plugin's McMaster folder is the app's parts folder.";

/// Whether the app's `app.json` (None: no such file) says it is running at `now` (seconds since 1970).
pub fn app_running(app_json: Option<&[u8]>, now: u64) -> Result<(), String> {
    let heartbeat = app_json
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(bytes).ok())
        .and_then(|v| v.get("heartbeat").and_then(serde_json::Value::as_u64));
    match heartbeat {
        Some(at) if at.saturating_add(STALE_AFTER_S) >= now => Ok(()),
        _ => Err(NOT_RUNNING.to_string()),
    }
}

pub fn request(now: u64) -> String {
    serde_json::json!({ "requested_at": now }).to_string()
}

#[cfg(target_arch = "wasm32")]
mod plugin {
    wit_bindgen::generate!({ path: "wit", world: "command-plugin" });

    use craft::plugin::types::{FieldFailure, PluginError};
    use craft::plugin::{clock, commands, files};

    struct Plugin;

    impl exports::craft::plugin::entry::Guest for Plugin {
        fn execute(entry: String, _params: String) -> Result<String, PluginError> {
            if entry != "open" {
                return Err(PluginError::InvalidInput(FieldFailure { field: "entry".into(), reason: format!("no entry `{entry}`") }));
            }
            // The dialog previews the entry on a scratch design without the folder grant: nothing to show, so
            // nothing to do until Run.
            let preview = commands::run("plugin.preview", "{}")?;
            if serde_json::from_str::<serde_json::Value>(&preview).is_ok_and(|v| v["preview"] == true) {
                return Ok(serde_json::json!({ "preview": true }).to_string());
            }
            let now = clock::now();
            // A file that isn't there is `invalid-input` for its path: the app has never run with this folder.
            let app = match files::read_file(crate::GRANT, crate::APP_FILE) {
                Ok(bytes) => Some(bytes),
                Err(PluginError::InvalidInput(_)) => None,
                Err(e) => return Err(e),
            };
            // Invalid input reads "McMaster-Carr: <reason>"; Unsupported would add "does not support this".
            crate::app_running(app.as_deref(), now).map_err(|reason| PluginError::InvalidInput(FieldFailure { field: "app".into(), reason }))?;
            files::write_file(crate::GRANT, crate::REQUEST_FILE, crate::request(now).as_bytes())?;
            Ok(serde_json::json!({ "requested": true }).to_string())
        }
    }

    export!(Plugin);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn running_only_with_a_fresh_heartbeat() {
        let now = 1_800_000_000;
        assert!(app_running(Some(br#"{"pid":4,"heartbeat":1800000000}"#), now).is_ok());
        assert!(app_running(Some(br#"{"heartbeat":1799999880}"#), now).is_ok());
        // A clock a little behind the app's is not a stale heartbeat.
        assert!(app_running(Some(br#"{"heartbeat":1800000030}"#), now).is_ok());
        assert_eq!(app_running(Some(br#"{"heartbeat":1799999879}"#), now), Err(NOT_RUNNING.into()));
        assert!(app_running(None, now).is_err());
        assert!(app_running(Some(b"not json"), now).is_err());
        assert!(app_running(Some(br#"{"heartbeat":"soon"}"#), now).is_err());
    }

    #[test]
    fn request_names_the_time() {
        assert_eq!(request(5), r#"{"requested_at":5}"#);
    }
}
