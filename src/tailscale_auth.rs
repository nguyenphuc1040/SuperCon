use axum::{
    extract::{ConnectInfo, Request},
    http::StatusCode,
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::{json, Value};
use std::{net::SocketAddr, time::Duration};

fn untagged(node: &Value) -> bool {
    node.get("Tags")
        .is_none_or(|v| v.is_null() || v.as_array().is_some_and(Vec::is_empty))
}

fn same_owner(status: &Value, identity: &Value, ip: std::net::IpAddr) -> bool {
    let local = &status["Self"];
    let remote = &identity["Node"];
    let owner = local["UserID"].as_u64().filter(|id| *id > 0);
    status["BackendState"] == "Running"
        && owner.is_some()
        && owner == remote["User"].as_u64()
        && owner == identity["UserProfile"]["ID"].as_u64()
        && untagged(local)
        && untagged(remote)
        && remote["Addresses"].as_array().is_some_and(|addresses| {
            addresses.iter().any(|a| {
                a.as_str()
                    .and_then(|s| s.split('/').next())
                    .and_then(|s| s.parse::<std::net::IpAddr>().ok())
                    == Some(ip)
            })
        })
}

async fn whois(peer: SocketAddr) -> Option<Value> {
    let exe = std::env::var("SUPERCON_TAILSCALE")
        .unwrap_or_else(|_| "C:\\Program Files\\Tailscale\\tailscale.exe".into());
    let output = tokio::time::timeout(
        Duration::from_secs(8),
        tokio::process::Command::new(exe)
            .creation_flags(0x08000000)
            .args(["whois", "--json", &peer.ip().to_string()])
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    if !output.status.success() {
        return None;
    }
    serde_json::from_slice(&output.stdout).ok()
}

pub async fn guard(request: Request, next: Next) -> Response {
    let path = request.uri().path();
    if !(path.starts_with("/api/") || path == "/ws") || path == "/api/local/control" {
        return next.run(request).await;
    }
    // Prevent a web page on a different origin from opening a credential-free session.
    if let Some(origin) = request.headers().get("origin") {
        let host = request
            .headers()
            .get("host")
            .and_then(|h| h.to_str().ok())
            .unwrap_or("");
        if origin.to_str().ok() != Some(format!("http://{host}").as_str()) {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({"error":"Nguồn kết nối không được phép"})),
            )
                .into_response();
        }
    }
    let Some(peer) = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|p| p.0)
    else {
        return StatusCode::FORBIDDEN.into_response();
    };
    let (status, identity) = tokio::join!(crate::tailscale(), whois(peer));
    let host = request
        .headers()
        .get("host")
        .and_then(|h| h.to_str().ok())
        .unwrap_or("");
    if !matches!((status, identity), (Ok(ref s), Some(ref i)) if same_owner(s, i, peer.ip()) && valid_host(s, host))
    {
        return (StatusCode::FORBIDDEN, Json(json!({"error":"Chỉ thiết bị cùng tài khoản Tailscale được phép kết nối. Kiểm tra Tailscale trên hai máy."}))).into_response();
    }
    next.run(request).await
}

fn valid_host(status: &Value, host: &str) -> bool {
    let Some(name) = host.strip_suffix(":9876") else {
        return false;
    };
    let dns = status["Self"]["DNSName"]
        .as_str()
        .unwrap_or("")
        .trim_end_matches('.');
    (!dns.is_empty() && name.eq_ignore_ascii_case(dns))
        || status["TailscaleIPs"]
            .as_array()
            .is_some_and(|ips| ips.iter().any(|ip| ip.as_str() == Some(name)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn identity_must_match_owner_and_source_address() {
        let status = json!({"BackendState":"Running","Self":{"UserID":42}});
        let identity =
            json!({"Node":{"User":42,"Addresses":["100.64.0.2/32"]},"UserProfile":{"ID":42}});
        let ip = "100.64.0.2".parse().unwrap();
        assert!(same_owner(&status, &identity, ip));
        assert!(!same_owner(
            &status,
            &identity,
            "100.64.0.3".parse().unwrap()
        ));
        let mut other = identity.clone();
        other["Node"]["User"] = json!(43);
        assert!(!same_owner(&status, &other, ip));
        let mut tagged = identity.clone();
        tagged["Node"]["Tags"] = json!(["tag:server"]);
        assert!(!same_owner(&status, &tagged, ip));
        let mut tagged_host = status.clone();
        tagged_host["Self"]["Tags"] = json!(["tag:server"]);
        assert!(!same_owner(&tagged_host, &identity, ip));
        let mut offline = status.clone();
        offline["BackendState"] = json!("Stopped");
        assert!(!same_owner(&offline, &identity, ip));
        assert!(!same_owner(&json!({}), &json!({}), ip));
        let status = json!({"Self":{"DNSName":"pc.example.ts.net."},"TailscaleIPs":["100.64.0.2"]});
        assert!(valid_host(&status, "pc.example.ts.net:9876"));
        assert!(valid_host(&status, "100.64.0.2:9876"));
        assert!(!valid_host(&status, "attacker.example:9876"));
    }
}
