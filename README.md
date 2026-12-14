# SuperCon Desktop 0.2

Ứng dụng Windows điều khiển máy tính qua Tailscale. Máy chủ viết bằng Rust; cửa sổ desktop dùng WinForms/WebView2, tự quản lý tiến trình máy chủ và bộ mã hóa. Không cần tài khoản hay API key riêng của SuperCon.

## Sử dụng Windows

1. Giải nén toàn bộ bản Desktop, chạy **SuperCon.Desktop.exe**. Giữ các file đi kèm, đặc biệt `SuperCon.exe` và `ffmpeg.exe`.
2. Tailscale phải đang đăng nhập trên cả hai máy. Cho phép **TCP 9876** cho giao diện/kết nối và **UDP 9877–9897** cho video, trong Tailscale ACL và Windows Firewall nếu bị chặn. Ứng dụng không tự sửa ACL hay firewall, không mở cổng router.
3. Đăng nhập cùng tài khoản Tailscale trên các máy. Danh sách thiết bị tự tải; bấm máy Windows để kết nối trực tiếp, không nhập mã. Kết nối mới cho phép nhập địa chỉ Tailscale hoặc MagicDNS `.ts.net`.
4. Danh sách thiết bị lấy từ `tailscale status --json`; online chỉ có nghĩa Tailscale online. Mỗi máy Windows đích cần chạy SuperCon. Máy Android hiện chỉ làm client.
5. Trong phiên, nút **Cài đặt phiên** chứa chất lượng 1080p60 / 720p60 / 1080p tối đa 120 fps và đường truyền. Fps thực tế bị giới hạn bởi tần số quét màn hình chính của máy chủ (Desktop Duplication không chụp nhanh hơn màn hình làm mới), tốc độ CPU khi dùng x264, và màn hình máy điều khiển cũng cần tần số quét cao để thấy lợi ích. Ứng dụng thử NVENC, AMD AMF, Intel QSV bằng cách mã hóa thực tế rồi chọn bộ hoạt động. Nếu GPU không có bộ mã hóa (ví dụ Radeon RX 6500 XT/6400, CPU Intel dòng F không có iGPU), ứng dụng tự dùng H.264 x264 trên CPU với preset ultrafast/zerolatency; khi khởi động đo tốc độ CPU để chọn giới hạn 1080p60, 720p60 hoặc 720p30. Bộ mã hóa đang dùng hiển thị trong Thông số kết nối. Có thể chọn JPEG tương thích tối đa khoảng 15 fps.
6. Trong **Chia sẻ máy này**, **Chỉ cho phép xem màn hình** chặn input; **Ngắt phiên hiện tại** đóng phiên đang chạy. Máy cùng tài khoản có thể chủ động kết nối lại; **Dừng chia sẻ** để chặn mọi kết nối mới. **Dừng chia sẻ** dừng host. Đóng ứng dụng dừng toàn bộ tiến trình; Thu xuống khay trong Cài đặt giữ chia sẻ và thông báo rõ.
7. Desktop dùng chuột và bàn phím thật, không có bàn rê/nút chuột/bàn phím ảo. Phím hệ thống được chuyển tới máy từ xa khi vùng màn hình được chọn. **Ctrl+Shift+F12** trả phím về máy này; bật lại trong Cài đặt phiên. Ctrl+Alt+Del và secure desktop của Windows không hỗ trợ.

Giao diện có thanh bên, tìm thiết bị và hai chế độ sáng/tối. Khi điều khiển, thanh bên tự thu để dành chỗ cho video. Toàn màn hình mở rộng cả cửa sổ Windows; chức năng nâng cao nằm trong menu thay vì hai thanh công cụ. Xem `UI-ARCHITECTURE.md` cho cấu trúc module.

Windows 10/11 x64 cần Microsoft Edge WebView2 Runtime (thường đi kèm Edge). Bản Desktop đóng gói .NET runtime; máy sử dụng không cần cài Rust hay .NET SDK. Chạy ở tài khoản đăng nhập có desktop đang mở. SendInput tuân theo giới hạn quyền Windows: ứng dụng thường không điều khiển được cửa sổ quyền admin.

## Đường video và độ trễ

DXGI Desktop Duplication (`ddagrab`) → FFmpeg H.264 encoder (ưu tiên GPU, dự phòng CPU x264) → RTP localhost → Rust WebRTC → DTLS/SRTP qua Tailscale → WebView2/browser. Chỉ quảng bá ICE IPv4 của Tailscale; không cấu hình public STUN/TURN. Chuột dùng DataChannel unordered/unreliable để tránh chờ gói cũ; phím/nút dùng DataChannel reliable. WebSocket giữ xác thực Tailscale, signaling, heartbeat và kênh dự phòng. B-frames và lookahead tắt, buffer mã hóa nhỏ, receiver yêu cầu buffer phát thấp. Encoder được dừng khi đổi profile/đóng phiên; Windows Job Objects ngăn host hoặc encoder sống sót khi ứng dụng bị đóng đột ngột.

Capture DXGI vẫn có bước tải frame về RAM và đổi màu trước encoder; đây chưa phải pipeline GPU zero-copy. Mục tiêu là 60 fps, không cam kết mọi GPU/mạng đều đạt 60. Chất lượng và mức bitrate thay đổi bằng selector. Trên mạng nghẽn, chọn 720p60 hoặc 720p30; chưa có bộ điều khiển bitrate thích ứng tự động. IDR định kỳ mỗi giây và WebRTC NACK hỗ trợ phục hồi mất gói.

Thanh thông số hiển thị fps nhận được, bitrate nhận, RTT, thời gian giải mã và thời gian bộ đệm. Các giá trị giải mã/bộ đệm không phải độ trễ từ thao tác tới màn hình. Kiểm thử loopback hiện đạt xấp xỉ 60 fps ở 1920×1080 bằng AMD AMF; báo cáo thực tế trong `test-results/encoder-stream.json` và `native-video.json`. Cần hai thiết bị và mạng thực để xác nhận trải nghiệm từ xa, nhất là khi Tailscale phải qua DERP.

## Điện thoại

Giao diện trình duyệt có Bàn rê mặc định, cuộn hai ngón, giữ 450 ms rồi rê để kéo, nút chuột trái/phải, giữ chuột, zoom 100–400%, phím tắt và ô gửi Unicode tiếng Việt. Chuyển Bàn rê khi muốn kéo vùng ảnh đã zoom. Ctrl+C/V tác động clipboard máy từ xa; chưa đồng bộ clipboard điện thoại.

## Xây dựng và kiểm thử

- `./build.ps1`: Rust host và bộ mã hóa trong `dist`.
- `./build-desktop.ps1`: thêm ứng dụng Windows self-contained trong `dist/Desktop`.
- `npm install`, `npx playwright install chromium`, `npm test`: kiểm thử tuần tự host và desktop. Cần Tailscale chạy, port 9876/9223 trống và GPU hỗ trợ mã hóa. Kiểm thử mở cửa sổ native, nhận video, đổi độ phân giải, JPEG fallback, độc quyền phiên, thu hồi phiên và kết thúc tiến trình khi UI bị đóng đột ngột. Không gửi thao tác bàn phím/chuột vào ứng dụng người dùng.
- Rust stable + bộ công cụ Windows (MSVC hoặc MinGW); workspace này có toolchain cục bộ trong `.tools`. Desktop cần .NET 10 SDK để build.
- `SUPERCON_FFMPEG` chỉ định executable FFmpeg khác; `SUPERCON_TAILSCALE` chỉ định CLI Tailscale. Mã driver NVENC không tương thích được báo rõ; AMF/QSV được thử tiếp.

## Phạm vi hiện tại

Nhận điều khiển: Windows, màn hình chính. Chưa có âm thanh hệ thống, truyền file, đồng bộ clipboard, chọn nhiều màn hình, dịch vụ điều khiển trước đăng nhập, UAC secure desktop, bộ cài có chữ ký, tự cập nhật hay kiểm toán bảo mật độc lập. APK Android native đã được đóng gói sau bước desktop; xem ANDROID.md. Không coi phép đo loopback là kiểm chứng ngoài mạng hoặc trên mọi dòng GPU.

Xem `THIRD-PARTY.md` và `FFmpeg-LICENSE.txt` cho thành phần đóng gói. Tham chiếu: [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli), [FFmpeg](https://ffmpeg.org/ffmpeg-all.html), [webrtc-rs](https://github.com/webrtc-rs/webrtc).


Máy chủ xác minh địa chỉ nguồn bằng `tailscale whois --json`, đối chiếu User ID với chủ máy hiện tại. Từ chối máy khác tài khoản, máy gắn tag và kết nối không xác minh được. Token nội bộ chỉ dành cho điều khiển host cục bộ, không cấp quyền xem/điều khiển từ xa.
