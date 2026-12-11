use serde_json::Value;
use std::sync::Mutex;
use windows_sys::Win32::{
    Graphics::Gdi::*,
    UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
};
static HELD: Mutex<Vec<u16>> = Mutex::new(Vec::new());
pub fn capture(max_width: u32, quality: u8) -> Result<Vec<u8>, String> {
    unsafe {
        let w = GetSystemMetrics(SM_CXSCREEN);
        let h = GetSystemMetrics(SM_CYSCREEN);
        if w <= 0 || h <= 0 {
            return Err("No display".into());
        }
        let dc = GetDC(std::ptr::null_mut());
        let mem = CreateCompatibleDC(dc);
        let bmp = CreateCompatibleBitmap(dc, w, h);
        if dc.is_null() || mem.is_null() || bmp.is_null() {
            if !bmp.is_null() {
                DeleteObject(bmp);
            }
            if !mem.is_null() {
                DeleteDC(mem);
            }
            if !dc.is_null() {
                ReleaseDC(std::ptr::null_mut(), dc);
            }
            return Err("GDI allocation".into());
        }
        let old = SelectObject(mem, bmp);
        let copied = BitBlt(mem, 0, 0, w, h, dc, 0, 0, SRCCOPY | CAPTUREBLT);
        // GDI screen capture excludes the pointer; paint it so touchpad users can aim.
        let mut cursor: CURSORINFO = std::mem::zeroed();
        cursor.cbSize = std::mem::size_of::<CURSORINFO>() as u32;
        if GetCursorInfo(&mut cursor) != 0 && cursor.flags == CURSOR_SHOWING {
            let mut icon: ICONINFO = std::mem::zeroed();
            if GetIconInfo(cursor.hCursor, &mut icon) != 0 {
                DrawIconEx(
                    mem,
                    cursor.ptScreenPos.x - icon.xHotspot as i32,
                    cursor.ptScreenPos.y - icon.yHotspot as i32,
                    cursor.hCursor,
                    0,
                    0,
                    0,
                    std::ptr::null_mut(),
                    DI_NORMAL,
                );
                if !icon.hbmMask.is_null() {
                    DeleteObject(icon.hbmMask);
                }
                if !icon.hbmColor.is_null() {
                    DeleteObject(icon.hbmColor);
                }
            }
        }
        SelectObject(mem, old);
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        info.bmiHeader.biWidth = w;
        info.bmiHeader.biHeight = -h;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        info.bmiHeader.biCompression = BI_RGB;
        let mut raw = vec![0u8; w as usize * h as usize * 4];
        let rows = GetDIBits(
            mem,
            bmp,
            0,
            h as u32,
            raw.as_mut_ptr().cast(),
            &mut info,
            DIB_RGB_COLORS,
        );
        DeleteObject(bmp);
        DeleteDC(mem);
        ReleaseDC(std::ptr::null_mut(), dc);
        if copied == 0 || rows == 0 {
            return Err("Capture failed".into());
        }
        let mut rgb = Vec::with_capacity(w as usize * h as usize * 3);
        for p in raw.chunks_exact(4) {
            rgb.extend_from_slice(&[p[2], p[1], p[0]]);
        }
        let img = image::RgbImage::from_raw(w as u32, h as u32, rgb).ok_or("Invalid frame")?;
        let resized = if w as u32 > max_width {
            image::imageops::resize(
                &img,
                max_width,
                (h as u64 * max_width as u64 / w as u64).max(1) as u32,
                image::imageops::FilterType::Triangle,
            )
        } else {
            img
        };
        let mut out = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality)
            .encode_image(&resized)
            .map_err(|e| e.to_string())?;
        Ok(out)
    }
}
fn send_key(vk: u16, up: bool) {
    unsafe {
        let i = INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if up { KEYEVENTF_KEYUP } else { 0 },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        SendInput(1, &i, std::mem::size_of::<INPUT>() as i32);
    }
}
pub fn release() {
    let mut held = HELD.lock().unwrap();
    for vk in held.drain(..) {
        send_key(vk, true);
    }
    unsafe {
        mouse_event(MOUSEEVENTF_LEFTUP | MOUSEEVENTF_RIGHTUP, 0, 0, 0, 0);
    }
}
pub fn input(v: &Value) {
    unsafe {
        match v["type"].as_str().unwrap_or("") {
            "move" => {
                let x = v["x"].as_f64().unwrap_or(0.5).clamp(0., 1.);
                let y = v["y"].as_f64().unwrap_or(0.5).clamp(0., 1.);
                SetCursorPos(
                    (x * (GetSystemMetrics(SM_CXSCREEN) - 1) as f64) as i32,
                    (y * (GetSystemMetrics(SM_CYSCREEN) - 1) as f64) as i32,
                );
            }
            "relative" => {
                let dx = v["dx"].as_f64().unwrap_or(0.).clamp(-200., 200.) as i32;
                let dy = v["dy"].as_f64().unwrap_or(0.).clamp(-200., 200.) as i32;
                mouse_event(MOUSEEVENTF_MOVE, dx, dy, 0, 0);
            }
            "button" => {
                // Carry the click position on the reliable channel too. Pointer motion
                // travels independently and may arrive after the button packet.
                if let (Some(x), Some(y)) = (v["x"].as_f64(), v["y"].as_f64()) {
                    if x.is_finite() && y.is_finite() {
                        SetCursorPos(
                            (x.clamp(0., 1.) * (GetSystemMetrics(SM_CXSCREEN) - 1) as f64) as i32,
                            (y.clamp(0., 1.) * (GetSystemMetrics(SM_CYSCREEN) - 1) as f64) as i32,
                        );
                    }
                }
                let right = v["button"] == "right";
                let up = v["up"] == true;
                mouse_event(
                    match (right, up) {
                        (false, false) => MOUSEEVENTF_LEFTDOWN,
                        (false, true) => MOUSEEVENTF_LEFTUP,
                        (true, false) => MOUSEEVENTF_RIGHTDOWN,
                        (true, true) => MOUSEEVENTF_RIGHTUP,
                    },
                    0,
                    0,
                    0,
                    0,
                );
            }
            "scroll" => mouse_event(
                MOUSEEVENTF_WHEEL,
                0,
                0,
                v["delta"].as_i64().unwrap_or(0).clamp(-480, 480) as i32,
                0,
            ),
            "key" => {
                let k = v["vk"].as_u64().unwrap_or(0);
                if (1..=254).contains(&k) {
                    let mut held = HELD.lock().unwrap();
                    let up = v["up"] == true;
                    if up {
                        held.retain(|x| *x != k as u16);
                    } else if !held.contains(&(k as u16)) {
                        held.push(k as u16);
                    }
                    send_key(k as u16, up);
                }
            }
            "text" => {
                if let Some(s) = v["text"].as_str() {
                    for code in s.chars().take(512).collect::<String>().encode_utf16() {
                        for up in [false, true] {
                            let i = INPUT {
                                r#type: INPUT_KEYBOARD,
                                Anonymous: INPUT_0 {
                                    ki: KEYBDINPUT {
                                        wVk: 0,
                                        wScan: code,
                                        dwFlags: KEYEVENTF_UNICODE
                                            | if up { KEYEVENTF_KEYUP } else { 0 },
                                        time: 0,
                                        dwExtraInfo: 0,
                                    },
                                },
                            };
                            SendInput(1, &i, std::mem::size_of::<INPUT>() as i32);
                        }
                    }
                }
            }
            "release" => release(),
            _ => {}
        }
    }
}
