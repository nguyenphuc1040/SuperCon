# SuperCon Android 0.2

Ứng dụng Android native Java + WebRTC, không dùng WebView. Android 8 trở lên; có ABI ARM và x86. Mặc định 720p60 / 6 Mbps; nút Chất lượng có thêm 1080p60 và 720p30.

## Cài và kết nối

1. Chép `dist/SuperCon-Android.apk` vào điện thoại và cài. APK ký bằng khóa cục bộ của dự án, chưa phát hành trên Google Play.
2. Bật Tailscale trên điện thoại và Windows. Chạy SuperCon Desktop trên máy cần điều khiển.
3. Nhập IPv4 Tailscale hoặc tên MagicDNS `.ts.net` cùng mã ghép nối của máy Windows. Chọn Lấy danh sách máy hoặc Kết nối. Mỗi máy đích cần chạy SuperCon và có mã riêng.
4. Cho phép TCP 9876 và UDP 9877–9897 giữa hai máy. Ứng dụng không tự sửa ACL hay firewall, không cần API key quản trị tailnet. Danh sách Tailscale được đọc từ máy Windows đã ghép nối.

## Thao tác

- Dọc: video trên, bàn rê dưới. Ngang: video trái, điều khiển phải. Cột điều khiển và hàng phím tắt có thể cuộn. Toàn màn ẩn bàn rê; bấm Hiện bàn rê để trở lại.
- Bàn rê: rê một ngón di chuột, chạm nhấp trái, giữ 450 ms rồi rê để kéo; hai ngón cuộn. Giữ kéo khóa nút trái, bấm lại để thả.
- Chạm vào ảnh để nhấp đúng vị trí; chụm hai ngón zoom 1–4×, rê ảnh đã zoom để chọn vùng nhìn. Vừa màn đặt lại zoom/pan. Bàn rê điều khiển chuột độc lập vùng nhìn.
- Ô nhập hỗ trợ IME tiếng Việt, gửi tối đa 512 ký tự mỗi lần. Phím tắt gồm Esc, Tab, Enter, Delete, mũi tên, Win, Ctrl C/V, Alt Tab. Ctrl C/V tác động clipboard Windows; chưa đồng bộ clipboard điện thoại.
- Rời ứng dụng sẽ đóng phiên và nhả phím/chuột. Chọn Chất lượng để kết nối lại. Chỉ địa chỉ máy được lưu; mã giữ trong bộ nhớ.

## Kiểm chứng

Điện thoại thật ưu tiên MediaCodec phần cứng qua `DefaultVideoDecoderFactory`. Giả lập ranchu/goldfish dùng codec phần mềm Android vì codec goldfish của môi trường kiểm thử trả hình đen. Đã kiểm tra nhận video thật, bố cục dọc/ngang, toàn màn và giải phóng phiên khi xuống nền. Codec phần mềm giả lập đạt khoảng 5–22 fps; đây không phải phép đo hiệu năng điện thoại thật.

Desktop đo khoảng 56–60 fps 1080p trên cùng máy. Chưa có điện thoại vật lý để đo MediaCodec hoặc độ trễ đầu cuối giữa hai thiết bị. Hiệu năng phụ thuộc GPU, codec, mạng và đường direct/DERP của Tailscale. Chưa có âm thanh, truyền file hay clipboard đồng bộ.

## Build

Chạy `./build-android.ps1` với JDK 17 và Android SDK command-line tools. Script dùng Gradle 8.13, AGP 8.13.2, SDK 36; tạo APK release, căn chỉnh thư viện native trang 16 KB, ký và kiểm tra chữ ký. Xuất `dist/SuperCon-Android.apk`.

Khóa và mật khẩu ký tạo cục bộ trong `.tools/android-signing`, được bỏ qua khỏi source control và không đóng gói vào APK. Giữ lại thư mục này để ký các bản cập nhật.

Kiểm thử: cài APK, mở giả lập và chạy `node tests/android.integration.mjs`. Mặc định dùng adb `C:/platform-tools` và thiết bị `emulator-5554`; có thể đặt `SUPERCON_ANDROID_SERIAL`. Test xóa dữ liệu ứng dụng SuperCon trong giả lập; không chạy cùng `npm test` mặc định.
