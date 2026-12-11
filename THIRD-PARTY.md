# Third-party components

SuperCon runs FFmpeg as a separate executable. The bundled build is FFmpeg 8.0.1 essentials from GyanD/codexffmpeg, Windows x64 GPL (GPL v3 or later). See FFmpeg-LICENSE.txt in the distribution. FFmpeg is not developed by SuperCon.

- Upstream source: https://ffmpeg.org/releases/ffmpeg-8.0.1.tar.xz
- Build scripts and dependency recipes: https://github.com/GyanD/codexffmpeg
- Exact build artifact: https://github.com/GyanD/codexffmpeg/releases/download/8.0.1/ffmpeg-8.0.1-essentials_build.zip
- FFmpeg license information: https://ffmpeg.org/legal.html

The Rust host uses webrtc-rs (MIT/Apache-2.0), Axum (MIT), Tokio (MIT), image (MIT/Apache-2.0) and their dependencies. Exact dependency versions are in Cargo.lock. The Windows interface uses Microsoft.Web.WebView2 under its NuGet license and the .NET runtime under the MIT license with its third-party notices. WebView2 Runtime is supplied by Microsoft Edge on the system, and is required to run the desktop interface.

Android uses `io.github.webrtc-sdk:android:150.7871.10` (upstream WebRTC BSD license and bundled third-party components), from https://github.com/webrtc-sdk/android, and OkHttp 4.12.0 / Okio (Apache-2.0). Versions are specified in android/app/build.gradle. Native receive/render uses org.webrtc, Android MediaCodec and EGL.
