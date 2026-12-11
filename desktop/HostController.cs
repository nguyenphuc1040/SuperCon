using System.Diagnostics;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace SuperCon.Desktop;

/// <summary>Host process and permissions, independent of the desktop presentation.</summary>
internal sealed class HostController : IDisposable
{
    readonly ProcessLifetime lifetime = new();
    readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(8) };
    Process? process;
    public string Url { get; private set; } = "";
    public string PairingCode { get; private set; } = "";
    public string Status { get; private set; } = "Chưa chia sẻ máy này";
    public bool AllowInput { get; private set; } = true;
    public bool IsRunning => process is { HasExited: false };
    public event Action? Changed;

    public async Task StartAsync()
    {
        if (IsRunning) return;
        Status = "Đang bật chia sẻ…"; Changed?.Invoke();
        var exe = Path.Combine(AppContext.BaseDirectory, "SuperCon.exe");
        if (!File.Exists(exe)) throw new FileNotFoundException("Thiếu SuperCon.exe trong thư mục ứng dụng.");
        var ready = new TaskCompletionSource<(string Url, string Code)>(TaskCreationOptions.RunContinuationsAsynchronously);
        var errors = new StringBuilder(); string address = "";
        var child = new Process
        {
            StartInfo = new ProcessStartInfo(exe)
            {
                WorkingDirectory = AppContext.BaseDirectory, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            }, EnableRaisingEvents = true
        };
        process = child;
        child.OutputDataReceived += (_, e) =>
        {
            if (e.Data is null) return;
            var url = Regex.Match(e.Data, @"http://[\d.]+:9876"); if (url.Success) address = url.Value;
            var code = Regex.Match(e.Data, @": ([a-f0-9]{32})");
            if (code.Success) ready.TrySetResult((address, code.Groups[1].Value));
        };
        child.ErrorDataReceived += (_, e) => { if (e.Data is not null && errors.Length < 5000) errors.AppendLine(e.Data); };
        child.Exited += (_, _) =>
        {
            ready.TrySetException(new IOException(errors.Length > 0 ? errors.ToString() : "Máy chủ đã dừng. Kiểm tra Tailscale và cổng 9876."));
            if (ReferenceEquals(process, child)) { PairingCode = ""; Status = "Đã dừng chia sẻ"; Changed?.Invoke(); }
        };
        try
        {
            child.Start(); lifetime.Attach(child); child.BeginOutputReadLine(); child.BeginErrorReadLine();
            var info = await ready.Task.WaitAsync(TimeSpan.FromSeconds(20));
            Url = info.Url; PairingCode = info.Code; Status = "Đang chia sẻ qua Tailscale";
            await SetPermissionAsync(AllowInput); Changed?.Invoke();
        }
        catch { Stop(); throw; }
    }
    public async Task SetPermissionAsync(bool allow)
    {
        if (IsRunning) await ControlAsync(new { allowInput = allow });
        AllowInput = allow; Changed?.Invoke();
    }
    public Task RevokeAsync() => ControlAsync(new { disconnect = true });
    async Task ControlAsync(object value)
    {
        if (!IsRunning || PairingCode.Length == 0) return;
        using var request = new HttpRequestMessage(HttpMethod.Post, Url + "/api/local/control");
        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", PairingCode);
        request.Content = JsonContent.Create(value);
        using var response = await http.SendAsync(request); response.EnsureSuccessStatusCode();
        var data = await response.Content.ReadFromJsonAsync<JsonElement>();
        if (data.TryGetProperty("pairingCode", out var code)) PairingCode = code.GetString() ?? PairingCode;
        Changed?.Invoke();
    }
    public void Stop()
    {
        var child = process; process = null;
        try { if (child is { HasExited: false }) child.Kill(true); } catch (InvalidOperationException) { }
        child?.Dispose(); PairingCode = ""; Status = "Đã dừng chia sẻ"; Changed?.Invoke();
    }
    public void Dispose() { Stop(); lifetime.Dispose(); http.Dispose(); }
}
