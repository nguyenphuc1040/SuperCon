//! GPU or CPU encoder -> localhost RTP -> DTLS/SRTP over the Tailscale interface.
use anyhow::{anyhow, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{path::PathBuf, process::Stdio, sync::Arc, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::Command,
    sync::{mpsc, OnceCell},
    task::JoinHandle,
};
use webrtc::{
    api::{
        interceptor_registry::register_default_interceptors,
        media_engine::{MediaEngine, MIME_TYPE_H264},
        setting_engine::SettingEngine,
        APIBuilder,
    },
    ice::{
        network_type::NetworkType,
        udp_network::{EphemeralUDP, UDPNetwork},
    },
    interceptor::registry::Registry,
    peer_connection::{
        configuration::RTCConfiguration, peer_connection_state::RTCPeerConnectionState,
        sdp::session_description::RTCSessionDescription, RTCPeerConnection,
    },
    rtp::packet::Packet,
    rtp_transceiver::rtp_codec::RTCRtpCodecCapability,
    track::track_local::{
        track_local_static_rtp::TrackLocalStaticRTP, TrackLocal, TrackLocalWriter,
    },
    util::marshal::Unmarshal,
};

#[derive(Clone, Serialize)]
pub struct Encoder {
    pub name: String,
    pub label: String,
}
static ENCODER: OnceCell<Result<Encoder, String>> = OnceCell::const_new();
pub fn ffmpeg() -> PathBuf {
    std::env::var_os("SUPERCON_FFMPEG")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            std::env::current_exe()
                .unwrap()
                .parent()
                .unwrap()
                .join("ffmpeg.exe")
        })
}
fn command() -> Command {
    let mut c = Command::new(ffmpeg());
    c.creation_flags(0x08000000);
    c.kill_on_drop(true);
    c.stdin(Stdio::null());
    c
}
fn encoder_args(name: &str) -> Vec<&str> {
    match name {
        "h264_nvenc" => vec![
            "-c:v",
            "h264_nvenc",
            "-preset",
            "p1",
            "-tune",
            "ull",
            "-zerolatency",
            "1",
            "-rc",
            "cbr",
            "-rc-lookahead",
            "0",
            "-profile:v",
            "baseline",
        ],
        "h264_amf" => vec![
            "-c:v",
            "h264_amf",
            "-usage",
            "ultralowlatency",
            "-quality",
            "speed",
            "-rc",
            "cbr",
            "-profile:v",
            "constrained_baseline",
        ],
        "libx264" => vec![
            "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency",
            "-profile:v", "baseline", "-pix_fmt", "yuv420p",
        ],
        _ => vec![
            "-c:v",
            "h264_qsv",
            "-preset",
            "veryfast",
            "-look_ahead",
            "0",
            "-async_depth",
            "1",
            "-profile:v",
            "baseline",
        ],
    }
}
pub async fn encoder() -> Result<Encoder, String> {
    ENCODER.get_or_init(|| async {
        let mut errors=Vec::new();
        for (name,label) in [("h264_nvenc","NVIDIA NVENC"),("h264_amf","AMD AMF"),("h264_qsv","Intel Quick Sync"),("libx264","CPU · H.264 (x264)")] {
            let mut c=command(); c.args(["-hide_banner","-loglevel","error","-f","lavfi","-i","color=size=1280x720:rate=60","-frames:v","3","-vf","format=nv12"]);
            c.args(encoder_args(name)).args(["-bf","0","-f","null","-"]);
            match tokio::time::timeout(Duration::from_secs(12),c.output()).await {
                Ok(Ok(o)) if o.status.success()=>return Ok(Encoder{name:name.into(),label:label.into()}),
                Ok(Ok(o))=>errors.push(format!("{label}: {}",String::from_utf8_lossy(&o.stderr).chars().take(700).collect::<String>())),
                other=>errors.push(format!("{label}: {other:?}")),
            }
        }
        Err(format!("Không khởi tạo được mã hóa H.264 bằng GPU hoặc CPU. Kiểm tra FFmpeg hoặc chọn JPEG tương thích. {}",errors.join("\n")))
    }).await.clone()
}

#[derive(Clone, Deserialize)]
pub struct Options {
    #[serde(default = "width")]
    pub width: u32,
    #[serde(default = "fps")]
    pub fps: u32,
    #[serde(default = "bitrate")]
    pub bitrate: u32,
}
fn width() -> u32 {
    1920
}
fn fps() -> u32 {
    60
}
fn bitrate() -> u32 {
    12000
}
impl Default for Options {
    fn default() -> Self {
        Self {
            width: width(),
            fps: fps(),
            bitrate: bitrate(),
        }
    }
}
pub struct VideoSession {
    pub pc: Arc<RTCPeerConnection>,
    worker: JoinHandle<()>,
    rtcp: JoinHandle<()>,
}
impl Drop for VideoSession {
    fn drop(&mut self) {
        self.worker.abort();
        self.rtcp.abort();
        let pc = self.pc.clone();
        tokio::spawn(async move {
            let _ = pc.close().await;
        });
    }
}

pub async fn start(
    offer: RTCSessionDescription,
    ip: String,
    opts: Options,
    events: mpsc::Sender<Value>,
    allow_input: Arc<std::sync::atomic::AtomicBool>,
    revoke_generation: Arc<std::sync::atomic::AtomicU64>,
    generation: u64,
) -> Result<(VideoSession, RTCSessionDescription)> {
    let enc = encoder().await.map_err(|e| anyhow!(e))?;
    let mut m = MediaEngine::default();
    m.register_default_codecs()?;
    let registry = register_default_interceptors(Registry::new(), &mut m)?;
    let mut settings = SettingEngine::default();
    settings.set_network_types(vec![NetworkType::Udp4]);
    settings.set_ip_filter(Box::new(move |candidate| candidate.to_string() == ip));
    settings.set_udp_network(UDPNetwork::Ephemeral(EphemeralUDP::new(9877, 9897)?));
    let api = APIBuilder::new()
        .with_media_engine(m)
        .with_interceptor_registry(registry)
        .with_setting_engine(settings)
        .build();
    // No public STUN or TURN: candidates and encrypted media stay inside the tailnet.
    let pc = Arc::new(api.new_peer_connection(RTCConfiguration::default()).await?);
    let track = Arc::new(TrackLocalStaticRTP::new(
        RTCRtpCodecCapability {
            mime_type: MIME_TYPE_H264.into(),
            clock_rate: 90000,
            sdp_fmtp_line: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f"
                .into(),
            ..Default::default()
        },
        "desktop".into(),
        "supercon".into(),
    ));
    let sender = pc
        .add_track(track.clone() as Arc<dyn TrackLocal + Send + Sync>)
        .await?;
    let rtcp = tokio::spawn(async move {
        let mut b = [0u8; 1500];
        while sender.read(&mut b).await.is_ok() {}
    });
    let (connected_tx, mut connected_rx) = mpsc::channel(4);
    pc.on_peer_connection_state_change(Box::new(move |state| {
        let tx = connected_tx.clone();
        Box::pin(async move {
            let _ = tx.send(state).await;
        })
    }));
    pc.on_data_channel(Box::new(move |channel| {
        let revoke_generation = revoke_generation.clone();
        let allow_input = allow_input.clone();
        Box::pin(async move {
            let pointer = channel.label() == "pointer";
            let allow_input = allow_input.clone();
            channel.on_message(Box::new(move |msg| {
                let revoke_generation = revoke_generation.clone();
                let allow_input = allow_input.clone();
                Box::pin(async move {
                    if revoke_generation.load(std::sync::atomic::Ordering::SeqCst) != generation {
                        return;
                    }
                    if msg.data.len() > 8192 {
                        return;
                    }
                    if let Ok(v) = serde_json::from_slice::<Value>(&msg.data) {
                        if !allow_input.load(std::sync::atomic::Ordering::SeqCst)
                            && v["type"] != "release"
                        {
                            return;
                        }
                        if !pointer || matches!(v["type"].as_str(), Some("move" | "relative")) {
                            crate::desktop::input(&v);
                        }
                    }
                })
            }));
        })
    }));
    let setup = async {
        pc.set_remote_description(offer).await?;
        let answer = pc.create_answer(None).await?;
        let mut gathering = pc.gathering_complete_promise().await;
        pc.set_local_description(answer).await?;
        tokio::time::timeout(Duration::from_secs(10), gathering.recv()).await?;
        pc.local_description()
            .await
            .ok_or_else(|| anyhow!("Missing local SDP"))
    }
    .await;
    let answer = match setup {
        Ok(v) => v,
        Err(e) => {
            rtcp.abort();
            let _ = pc.close().await;
            return Err(e);
        }
    };
    let worker = tokio::spawn(async move {
        let result=async {
            tokio::time::timeout(Duration::from_secs(20),async {
                while let Some(s)=connected_rx.recv().await {if s==RTCPeerConnectionState::Connected{return Ok(());}if matches!(s,RTCPeerConnectionState::Failed|RTCPeerConnectionState::Closed){break;}}
                Err(anyhow!("WebRTC không kết nối được. Cho phép UDP 9877–9897 trong Tailscale ACL và Windows Firewall."))
            }).await??;
            stream(track,opts,enc,events.clone()).await
        }.await;
        if let Err(e) = result {
            let _ = events.send(json!({"videoError":e.to_string()})).await;
        }
    });
    Ok((VideoSession { pc, worker, rtcp }, answer))
}

async fn stream(
    track: Arc<TrackLocalStaticRTP>,
    opts: Options,
    enc: Encoder,
    events: mpsc::Sender<Value>,
) -> Result<()> {
    // Keep software encoding responsive on machines without a video encoder.
    let software = enc.name == "libx264";
    let width = opts.width.clamp(640, if software { 1280 } else { 3840 }) / 2 * 2;
    let fps = opts.fps.clamp(15, if software { 30 } else { 60 });
    let rate = opts.bitrate.clamp(1000, 50000);
    let udp = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
    let port = udp.local_addr()?.port();
    let mut cmd = command();
    cmd.args([
        "-hide_banner",
        "-loglevel",
        "warning",
        "-nostats",
        "-f",
        "lavfi",
        "-i",
        &format!("ddagrab=framerate={fps}:draw_mouse=1,hwdownload,format=bgra"),
        "-an",
        "-vf",
        &format!("scale='min({width},iw)':-2:flags=fast_bilinear,format=nv12,setpts=N/({fps}*TB)"),
    ]);
    cmd.args(encoder_args(&enc.name));
    cmd.args([
        "-b:v",
        &format!("{rate}k"),
        "-maxrate",
        &format!("{rate}k"),
        "-bufsize",
        &format!("{}k", (rate / 15).max(100)),
        "-bf",
        "0",
        "-g",
        &fps.to_string(),
        "-r",
        &fps.to_string(),
        "-fps_mode",
        "cfr",
        "-flush_packets",
        "1",
        "-payload_type",
        "96",
        "-f",
        "rtp",
        &format!("rtp://127.0.0.1:{port}?pkt_size=1200"),
        "-progress",
        "pipe:1",
        "-stats_period",
        "1",
    ]);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().context("Không chạy được ffmpeg.exe")?;
    let _job = crate::process_job::attach(child.id().context("Missing encoder process")?)?;
    let mut logs = BufReader::new(child.stderr.take().unwrap()).lines();
    let mut progress = BufReader::new(child.stdout.take().unwrap()).lines();
    let _ = events
        .send(
            json!({"videoStarted":true,"encoder":enc.label,"fps":fps,"bitrate":rate,"width":width}),
        )
        .await;
    let mut buf = vec![0u8; 65536];
    let mut error_log = String::new();
    let mut last_packet = std::time::Instant::now();
    let mut heartbeat = tokio::time::interval(Duration::from_secs(2));
    let mut log_open = true;
    let mut progress_open = true;
    loop {
        tokio::select! {
            packet=udp.recv(&mut buf)=>{let n=packet?;last_packet=std::time::Instant::now();let mut bytes=&buf[..n];if let Ok(packet)=Packet::unmarshal(&mut bytes){track.write_rtp(&packet).await?;}},
            line=logs.next_line(),if log_open=>match line?{Some(s)=>{if error_log.len()>4000{error_log.clear();}error_log.push_str(&s);error_log.push('\n');},None=>log_open=false},
            line=progress.next_line(),if progress_open=>match line?{Some(s)=>{if let Some(value)=s.strip_prefix("fps="){let _=events.try_send(json!({"encodeFps":value.trim().parse::<f64>().unwrap_or(0.)}));}},None=>progress_open=false},
            _=heartbeat.tick()=>{if let Some(status)=child.try_wait()?{return Err(anyhow!("Bộ mã hóa đã dừng ({status}): {error_log}"));}if last_packet.elapsed()>Duration::from_secs(12){return Err(anyhow!("Không nhận được video: {error_log}"));}}
        }
    }
}
