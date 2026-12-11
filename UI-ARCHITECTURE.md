# UI modules

Giao diện desktop dùng bố cục ấm, thanh bên và typography lấy cảm hứng từ Claude Desktop, giữ tên và chức năng SuperCon. Nền sáng/tối dùng cùng bộ token; không thêm framework hoặc nguồn font bên ngoài.

## WebView và trình duyệt

| Module | Trách nhiệm |
| --- | --- |
| `web/ui/shell.js` | Thanh bên, theme, kết nối mới, menu ứng dụng và bridge native |
| `web/ui/devices.js` | Trang thiết bị, tìm kiếm, trạng thái máy và danh sách thanh bên; tên máy luôn dùng textContent |
| `web/ui/session.js` | Thanh phiên nhỏ, cài đặt video, toàn màn hình và tính kích thước viewport |
| `web/ui/input.js` | Chuột/bàn phím thật, focus màn hình và nhả input khi rời cửa sổ |
| `web/ui/mobile-controls.js` | Bàn rê, nút chuột, zoom, phím tắt và nhập chữ; chỉ mount trên client cảm ứng |
| `web/ui/icons.js` | Icon SVG dùng chung |
| `web/ui/tokens.css` | Màu sắc, kiểu chữ, trạng thái và thành phần cơ bản |
| `shell.css`, `devices.css`, `session.css`, `mobile.css` | Style theo từng vùng UI |
| `web/app.js` | Điều phối xác thực, phiên WebRTC/WebSocket và báo cáo video; không chứa markup màn hình |
| `src/assets.rs` | Nhúng các module vào executable và chỉ phục vụ danh sách asset cho phép |

Desktop không mount bộ điều khiển cảm ứng. Vùng remote nhận input trực tiếp; chỉ chất lượng, toàn màn hình, ngắt phiên và thông số nằm trong thanh/menu. Theme được lưu cục bộ; thiết bị cùng tài khoản Tailscale kết nối không cần mã.

## Windows native

| Module | Trách nhiệm |
| --- | --- |
| `DesktopWindow.cs` | Cửa sổ WebView2, định tuyến và bridge; không có hai hàng nút native |
| `HostController.cs` | Tiến trình host, quyền điều khiển, mã ghép nối và thu hồi phiên, độc lập presentation |
| `HostSettingsDialog.cs` | Cài đặt chia sẻ máy này, chỉ hiển thị trong cửa sổ native cục bộ |
| `WindowPresentation.cs` | Toàn màn hình và khôi phục kích thước cửa sổ |
| `KeyboardCapture.cs` | Phím hệ thống, chỉ khi vùng remote có focus; Ctrl+Shift+F12 để thoát |
| `ProcessLifetime.cs` | Đóng host/encoder theo vòng đời cửa sổ |

Bridge không gửi token nội bộ cho trang web. Máy chủ xác minh cùng chủ tài khoản Tailscale bằng whois trước khi cho phép API và WebSocket.

## Kiểm tra

`npm test` kiểm tra native và browser bằng host/GPU/Tailscale thật. Có xác nhận desktop không chứa các nút cảm ứng, viewport không gây cuộn trang, phiên video vẫn hoạt động, đổi chất lượng/JPEG, toàn màn hình, không có ô nhập mã và dừng host khi cửa sổ bị đóng đột ngột. Kiểm thử điện thoại trình duyệt giữ bàn rê và zoom; APK Android native không bị thay đổi bởi đợt polish desktop này.
