//! Embedded, explicitly allowlisted UI modules; no filesystem paths are exposed.
use axum::{
    extract::Path,
    http::StatusCode,
    response::{IntoResponse, Response},
};
pub async fn ui_asset(Path(name): Path<String>) -> Response {
    let content = match name.as_str() {
        "icons.js" => include_str!("../web/ui/icons.js"),
        "shell.js" => include_str!("../web/ui/shell.js"),
        "devices.js" => include_str!("../web/ui/devices.js"),
        "session.js" => include_str!("../web/ui/session.js"),
        "input.js" => include_str!("../web/ui/input.js"),
        "mobile-controls.js" => include_str!("../web/ui/mobile-controls.js"),
        "tokens.css" => include_str!("../web/ui/tokens.css"),
        "shell.css" => include_str!("../web/ui/shell.css"),
        "devices.css" => include_str!("../web/ui/devices.css"),
        "session.css" => include_str!("../web/ui/session.css"),
        "mobile.css" => include_str!("../web/ui/mobile.css"),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    let mime = if name.ends_with(".css") {
        "text/css; charset=utf-8"
    } else {
        "text/javascript; charset=utf-8"
    };
    ([("content-type", mime)], content).into_response()
}
