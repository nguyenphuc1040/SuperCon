using System.Diagnostics;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace SuperCon.Desktop;

/// <summary>Native window and bridge. Navigation and session chrome live in web/ui modules.</summary>
public sealed class DesktopWindow : Form
{
    readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(250, 249, 245) };
    readonly HostController host = new();
    readonly NotifyIcon tray = new() { Icon = SystemIcons.Application, Text = "SuperCon Desktop", Visible = true };
    KeyboardCapture? keyboard;
    bool closing, sessionActive, remoteFocused, captureKeys = true, awaitingHostRecovery;
    string lastAutoPair = "";

    public DesktopWindow()
    {
        Text = "SuperCon"; Icon = SystemIcons.Application; Size = new Size(1320, 860); MinimumSize = new Size(900, 600);
        BackColor = Color.FromArgb(250, 249, 245); Controls.Add(web);
        var menu = new ContextMenuStrip();
        menu.Items.Add("Mở SuperCon", null, (_, _) => ShowApp());
        menu.Items.Add("Chia sẻ máy này", null, (_, _) => ShowHosting());
        menu.Items.Add("Dừng chia sẻ và thoát", null, (_, _) => Close());
        tray.ContextMenuStrip = menu; tray.DoubleClick += (_, _) => ShowApp();
        host.Changed += HostChanged;
        Shown += async (_, _) => await InitializeBrowserAsync();
        FormClosing += (_, _) => { closing = true; keyboard?.Dispose(); host.Changed -= HostChanged; host.Dispose(); tray.Visible = false; tray.Dispose(); };
    }
    async Task InitializeBrowserAsync()
    {
        try
        {
            var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SuperCon", "WebView");
            var environment = await CoreWebView2Environment.CreateAsync(null, data);
            await web.EnsureCoreWebView2Async(environment);
            web.CoreWebView2.Settings.AreDevToolsEnabled = Debugger.IsAttached || Environment.GetEnvironmentVariable("SUPERCON_DESKTOP_TEST") == "1";
            web.CoreWebView2.Settings.IsStatusBarEnabled = false; web.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            _ = new WindowPresentation(this, web);
            keyboard = new KeyboardCapture(Handle, () => captureKeys && sessionActive && remoteFocused && web.ContainsFocus,
                (vk, up) => BeginInvoke(() => { _ = web.ExecuteScriptAsync($"window.superconNativeKey?.({vk},{(up ? "true" : "false")});"); }),
                () => BeginInvoke(() => { captureKeys = false; _ = SyncCaptureAsync(); }));
            web.CoreWebView2.WebMessageReceived += async (_, e) => await ReceiveAsync(e);
            await web.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync("document.addEventListener('DOMContentLoaded',()=>{const s=document.querySelector('#session');if(s){const report=()=>chrome.webview.postMessage({sessionActive:!s.hidden});new MutationObserver(report).observe(s,{attributes:true,attributeFilter:['hidden']});report();}});");
            web.CoreWebView2.NavigationStarting += (_, e) => { if (e.Uri != "about:blank" && !ValidTarget(e.Uri)) e.Cancel = true; };
            web.CoreWebView2.NewWindowRequested += (_, e) => { e.Handled = true; if (ValidTarget(e.Uri)) web.CoreWebView2.Navigate(e.Uri); };
            web.CoreWebView2.NavigationCompleted += async (_, e) => { if (e.IsSuccess) { lastAutoPair = ""; await AutoPairAsync(); await SyncCaptureAsync(); } };
            await host.StartAsync(); web.CoreWebView2.Navigate(host.Url);
        }
        catch (Exception e)
        {
            awaitingHostRecovery = true;
            if (web.CoreWebView2 is not null)
                web.CoreWebView2.NavigateToString("<html lang='vi'><body style='margin:0;background:#faf9f5;color:#302e29;font:15px Segoe UI;display:grid;place-items:center;height:100vh'><main style='max-width:420px'><h1 style='font:32px Georgia'>SuperCon</h1><p>Bật Tailscale rồi mở chia sẻ máy này để tiếp tục.</p><button style='padding:12px 18px;border:1px solid #dfddd4;border-radius:8px;background:#f0eee6;cursor:pointer' onclick=\"chrome.webview.postMessage({action:'hosting'})\">Chia sẻ máy này</button></main></body></html>");
            MessageBox.Show(this, "Không khởi động được SuperCon.\n" + e.Message, "SuperCon", MessageBoxButtons.OK, MessageBoxIcon.Warning); ShowHosting();
        }
    }
    async Task ReceiveAsync(CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!ValidTarget(e.Source) && e.Source != "about:blank") return;
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson); var data = doc.RootElement;
            if (e.Source == "about:blank" && (!data.TryGetProperty("action", out var blankAction) || blankAction.GetString() != "hosting")) return;
            if (data.TryGetProperty("sessionActive", out var active)) { sessionActive = active.GetBoolean(); remoteFocused = sessionActive; await SyncCaptureAsync(); }
            if (!data.TryGetProperty("action", out var action)) return;
            switch (action.GetString())
            {
                case "hosting": ShowHosting(); break;
                case "tray": Hide(); tray.ShowBalloonTip(2000, "SuperCon đang chạy", "Máy vẫn chia sẻ. Mở lại từ khay hệ thống.", ToolTipIcon.Info); break;
                case "capture": captureKeys = data.GetProperty("enabled").GetBoolean(); await SyncCaptureAsync(); break;
                case "focus": remoteFocused = data.GetProperty("remote").GetBoolean(); await SyncCaptureAsync(); break;
            }
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or KeyNotFoundException) { }
    }
    Task SyncCaptureAsync()
    {
        if (web.CoreWebView2 is null || closing) return Task.CompletedTask;
        var enabled = captureKeys && sessionActive && remoteFocused;
        return web.ExecuteScriptAsync($"window.superconNativeCapture={(enabled ? "true" : "false")};window.dispatchEvent(new CustomEvent('supercon-native-state',{{detail:{{captureKeys:{(captureKeys ? "true" : "false")}}}}}));");
    }
    async Task AutoPairAsync()
    {
        if (web.CoreWebView2 is null || !host.IsRunning || host.PairingCode.Length == 0 || web.Source?.GetLeftPart(UriPartial.Authority) != host.Url || lastAutoPair == host.PairingCode) return;
        lastAutoPair = host.PairingCode;
        await web.ExecuteScriptAsync($"document.querySelector('#token').value={JsonSerializer.Serialize(host.PairingCode)};document.querySelector('#pair').requestSubmit();");
    }
    void HostChanged()
    {
        if (closing || !IsHandleCreated) return;
        BeginInvoke(async () =>
        {
            if (closing) return;
            if (awaitingHostRecovery && host.IsRunning && web.CoreWebView2 is not null)
            { awaitingHostRecovery = false; web.CoreWebView2.Navigate(host.Url); }
            else await AutoPairAsync();
        });
    }
    void ShowHosting() { using var settings = new HostSettingsDialog(host); settings.ShowDialog(this); }
    void ShowApp() { Show(); WindowState = FormWindowState.Normal; Activate(); }
    static bool ValidTarget(string raw)
    {
        if (!Uri.TryCreate(raw, UriKind.Absolute, out var uri) || uri.Scheme != "http" || uri.Port != 9876 || uri.UserInfo.Length > 0) return false;
        if (uri.Host.EndsWith(".ts.net", StringComparison.OrdinalIgnoreCase)) return true;
        return System.Net.IPAddress.TryParse(uri.Host, out var ip) && ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork && ip.GetAddressBytes()[0] == 100 && (ip.GetAddressBytes()[1] & 192) == 64;
    }
}
