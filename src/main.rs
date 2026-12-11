mod assets;
mod desktop;
mod process_job;
mod video;
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        ConnectInfo, State,
    },
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse},
    routing::{get, post},
    Json, Router,
};
use rand::RngCore;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, RwLock,
    },
    time::Duration,
};
use tokio::sync::Mutex;

#[derive(Clone)]
struct App {
    token: Arc<RwLock<String>>,
    busy: Arc<AtomicBool>,
    failures: Arc<Mutex<(u32, std::time::Instant)>>,
    ip: String,
    allow_input: Arc<AtomicBool>,
    generation: Arc<AtomicU64>,
}
async fn tailscale() -> Result<Value, String> {
    let exe = std::env::var("SUPERCON_TAILSCALE")
        .unwrap_or_else(|_| "C:\\Program Files\\Tailscale\\tailscale.exe".into());
    let out = tokio::time::timeout(
        Duration::from_secs(8),
        tokio::process::Command::new(exe)
            .creation_flags(0x08000000)
            .args(["status", "--json"])
            .output(),
    )
    .await
    .map_err(|_| "Tailscale timeout")?
    .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err("Không đọc được Tailscale. Hãy đăng nhập Tailscale.".into());
    }
    serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())
}
fn authorized(h: &HeaderMap, a: &App) -> bool {
    h.get("authorization").and_then(|v| v.to_str().ok())
        == Some(format!("Bearer {}", a.token.read().unwrap()).as_str())
}
async fn peers(State(a): State<App>, h: HeaderMap) -> impl IntoResponse {
    if !authorized(&h, &a) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"error":"Cần mã ghép nối"})),
        );
    }
    discovery_payload().await
}
// Device metadata is discoverable inside the tailnet; viewing or controlling a
// desktop still requires the host's pairing code at /api/check and /ws.
async fn discovery(ConnectInfo(peer): ConnectInfo<std::net::SocketAddr>) -> impl IntoResponse {
    let permitted=match peer.ip(){std::net::IpAddr::V4(ip)=>{let b=ip.octets();b[0]==100&&(b[1]&192)==64},_=>false};
    if !permitted{return (StatusCode::FORBIDDEN,Json(json!({"error":"Chỉ có thể khám phá thiết bị qua Tailscale"})));}
    discovery_payload().await
}
async fn discovery_payload() -> (StatusCode,Json<Value>) {
    match tailscale().await {
        Ok(v) => {
            let list: Vec<Value> = v["Peer"].as_object().into_iter().flat_map(|p| p.values()).chain(std::iter::once(&v["Self"])).map(|p| json!({"name":p["HostName"],"dns":p["DNSName"],"os":p["OS"],"online":p["Online"],"ip":p["TailscaleIPs"][0],"self":p["ID"]==v["Self"]["ID"]})).collect();
            (StatusCode::OK, Json(json!({"peers":list})))
        }
        Err(e) => (StatusCode::SERVICE_UNAVAILABLE, Json(json!({"error":e}))),
    }
}
async fn upgrade(ws: WebSocketUpgrade, State(a): State<App>) -> impl IntoResponse {
    ws.max_message_size(8192)
        .on_upgrade(move |socket| session(socket, a))
}
#[derive(Deserialize)]
struct Auth {
    token: String,
    #[serde(default)]
    transport: String,
}
async fn session(mut ws: WebSocket, a: App) {
    {
        let f = a.failures.lock().await;
        if f.0 >= 10 && f.1.elapsed() < Duration::from_secs(60) {
            return;
        }
    }
    let auth = match tokio::time::timeout(Duration::from_secs(10), ws.recv()).await {
        Ok(Some(Ok(Message::Text(t)))) => serde_json::from_str::<Auth>(&t)
            .ok()
            .filter(|x| x.token == *a.token.read().unwrap()),
        _ => None,
    };
    if auth.is_none() {
        let mut f = a.failures.lock().await;
        if f.1.elapsed() >= Duration::from_secs(60) {
            *f = (0, std::time::Instant::now());
        }
        f.0 += 1;
        return;
    }
    if a.busy.swap(true, Ordering::SeqCst) {
        let _ = ws
            .send(Message::Text(
                json!({"error":"Máy đang có phiên điều khiển khác"})
                    .to_string()
                    .into(),
            ))
            .await;
        return;
    }
    struct Guard(Arc<AtomicBool>);
    impl Drop for Guard {
        fn drop(&mut self) {
            desktop::release();
            self.0.store(false, Ordering::SeqCst);
        }
    }
    let _guard = Guard(a.busy.clone());
    let generation = a.generation.load(Ordering::SeqCst);
    let jpeg = auth.unwrap().transport == "jpeg";
    let mut video_session = None;
    let (events, mut event_rx) = tokio::sync::mpsc::channel::<Value>(32);
    let mut width = 1280u32;
    let mut quality = 65u8;
    let mut timer = tokio::time::interval(Duration::from_millis(66));
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let _ = ws
        .send(Message::Text(
            json!({"ready":true,"transport":if jpeg{"jpeg"}else{"webrtc"}})
                .to_string()
                .into(),
        ))
        .await;
    let mut heartbeat = tokio::time::interval(Duration::from_secs(5));
    let mut alive = std::time::Instant::now();
    loop {
        tokio::select! {
            _=heartbeat.tick()=>{
                if generation!=a.generation.load(Ordering::SeqCst){let _=ws.send(Message::Text(json!({"revoked":true}).to_string().into())).await;break;}
                if alive.elapsed()>Duration::from_secs(25){break;}
                if ws.send(Message::Ping(vec![].into())).await.is_err(){break;}
            },
            Some(event)=event_rx.recv()=>{if ws.send(Message::Text(event.to_string().into())).await.is_err(){break;}},
            msg=ws.recv() => match msg {
                Some(Ok(Message::Text(t))) => if let Ok(v)=serde_json::from_str::<Value>(&t) {
                    alive=std::time::Instant::now();
                    if v["type"]=="quality" { width=v["width"].as_u64().unwrap_or(1280).clamp(640,1920) as u32; quality=v["quality"].as_u64().unwrap_or(65).clamp(30,85) as u8; }
                    else if v["type"]=="offer" && !jpeg {
                        video_session.take();
                        desktop::release();
                        if let Ok(offer)=serde_json::from_value(v["sdp"].clone()) {
                            let opts=serde_json::from_value(v["options"].clone()).unwrap_or_default();
                            match video::start(offer,a.ip.clone(),opts,events.clone(),a.allow_input.clone(),a.generation.clone(),generation).await {
                                Ok((session,answer))=>{video_session=Some(session);let _=ws.send(Message::Text(json!({"answer":answer}).to_string().into())).await;},
                                Err(e)=>{let _=ws.send(Message::Text(json!({"videoError":e.to_string()}).to_string().into())).await;}
                            }
                        }
                    }
                    else if v["type"]=="ping" {let _=ws.send(Message::Text(json!({"pong":v["at"]}).to_string().into())).await;}
                    else if generation==a.generation.load(Ordering::SeqCst) && (a.allow_input.load(Ordering::SeqCst) || v["type"]=="release") { desktop::input(&v); }
                },
                Some(Ok(Message::Ping(p))) => { alive=std::time::Instant::now();if ws.send(Message::Pong(p)).await.is_err(){break;} },
                Some(Ok(Message::Pong(_))) => {alive=std::time::Instant::now();}, _=>break
            },
            _=timer.tick(), if jpeg => {
                let capture=tokio::task::spawn_blocking(move || desktop::capture(width,quality)).await;
                match capture {
                    Ok(Ok(bytes)) => if !matches!(tokio::time::timeout(Duration::from_secs(3), ws.send(Message::Binary(bytes.into()))).await,Ok(Ok(()))) { break; },
                    _ => { let _=ws.send(Message::Text(json!({"error":"Không chụp được màn hình. Máy có thể đang khóa."}).to_string().into())).await; break; }
                }
            }
        }
    }
}
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::SetProcessDPIAware();
    }
    let v = tailscale().await.map_err(std::io::Error::other)?;
    let ip = v["TailscaleIPs"]
        .as_array()
        .and_then(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .find(|s| !s.contains(':'))
        })
        .ok_or("Tailscale chưa có IPv4")?;
    let mut bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut bytes);
    let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    println!("SuperCon — http://{ip}:9876\nMã ghép nối (đổi mỗi lần khởi động): {token}\nChỉ chia sẻ mã với người được phép điều khiển. Ctrl+C để dừng.");
    let a = App {
        token: Arc::new(RwLock::new(token)),
        busy: Arc::new(AtomicBool::new(false)),
        failures: Arc::new(Mutex::new((0, std::time::Instant::now()))),
        ip: ip.to_owned(),
        allow_input: Arc::new(AtomicBool::new(true)),
        generation: Arc::new(AtomicU64::new(0)),
    };
    let app = Router::new()
        .route(
            "/",
            get(|| async { Html(include_str!("../web/index.html")) }),
        )
        .route(
            "/app.js",
            get(|| async {
                (
                    [("content-type", "text/javascript")],
                    include_str!("../web/app.js"),
                )
            }),
        )
        .route(
            "/style.css",
            get(|| async {
                (
                    [("content-type", "text/css")],
                    include_str!("../web/style.css"),
                )
            }),
        )
        .route("/api/peers", get(peers))
        .route("/api/discovery", get(discovery))
        .route("/ui/{file}", get(assets::ui_asset))
        .route(
            "/api/local/control",
            post(
                |State(a): State<App>,
                 ConnectInfo(peer): ConnectInfo<std::net::SocketAddr>,
                 h: HeaderMap,
                 Json(v): Json<Value>| async move {
                    if !authorized(&h, &a) || peer.ip().to_string() != a.ip {
                        return (
                            StatusCode::FORBIDDEN,
                            Json(json!({"error":"Chỉ máy chủ được thay đổi quyền"})),
                        );
                    }
                    if let Some(allow) = v["allowInput"].as_bool() {
                        a.allow_input.store(allow, Ordering::SeqCst);
                        if !allow {
                            desktop::release();
                        }
                    }
                    if v["disconnect"] == true {
                        let mut bytes = [0u8; 16];
                        rand::thread_rng().fill_bytes(&mut bytes);
                        *a.token.write().unwrap() =
                            bytes.iter().map(|b| format!("{b:02x}")).collect();
                        a.generation.fetch_add(1, Ordering::SeqCst);
                        desktop::release();
                    }
                    (
                        StatusCode::OK,
                        Json(json!({"pairingCode":a.token.read().unwrap().clone()})),
                    )
                },
            ),
        )
        .route(
            "/api/capabilities",
            get(|State(a): State<App>, h: HeaderMap| async move {
                if !authorized(&h, &a) {
                    return (
                        StatusCode::UNAUTHORIZED,
                        Json(json!({"error":"Cần ghép nối"})),
                    );
                }
                match video::encoder().await {
                    Ok(e) => (StatusCode::OK, Json(json!({"hardware":e,"maxFps":60}))),
                    Err(e) => (StatusCode::OK, Json(json!({"hardware":null,"error":e}))),
                }
            }),
        )
        .route("/ws", get(upgrade))
        .route(
            "/api/check",
            post(|State(a): State<App>, h: HeaderMap| async move {
                if authorized(&h, &a) {
                    StatusCode::NO_CONTENT
                } else {
                    StatusCode::UNAUTHORIZED
                }
            }),
        )
        .with_state(a);
    let listener = tokio::net::TcpListener::bind(format!("{ip}:9876")).await?;
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .with_graceful_shutdown(async {
        let _ = tokio::signal::ctrl_c().await;
    })
    .await?;
    Ok(())
}
