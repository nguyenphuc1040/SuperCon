namespace SuperCon.Desktop;

/// <summary>Local-only host settings. Pairing secrets are never sent to remote pages.</summary>
internal sealed class HostSettingsDialog : Form
{
    readonly HostController host;
    readonly TextBox code = new() { ReadOnly = true, UseSystemPasswordChar = true, Dock = DockStyle.Fill };
    readonly TextBox address = new() { ReadOnly = true, Dock = DockStyle.Fill };
    readonly Label status = new() { AutoSize = true };
    readonly CheckBox viewOnly = new() { Text = "Chỉ cho phép xem màn hình", AutoSize = true };
    readonly Button toggle = new() { AutoSize = true };
    bool rendering;
    static readonly Color Background = Color.FromArgb(250, 249, 245), TextColor = Color.FromArgb(48, 46, 41);
    public HostSettingsDialog(HostController host)
    {
        this.host = host;
        Text = "Chia sẻ máy này"; StartPosition = FormStartPosition.CenterParent; ClientSize = new Size(520, 540); AutoScroll = true;
        FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = MinimizeBox = false;
        BackColor = Background; ForeColor = TextColor; Font = new Font("Segoe UI", 10);
        var layout = new TableLayoutPanel { Dock = DockStyle.Top, Padding = new Padding(25), ColumnCount = 2, RowCount = 10, AutoSize = true };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); layout.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 100));
        void wide(Control c, int row) { layout.Controls.Add(c, 0, row); layout.SetColumnSpan(c, 2); c.Margin = new Padding(0, 6, 0, 10); }
        wide(new Label { Text = "Máy tính của bạn", Font = new Font("Georgia", 20), AutoSize = true }, 0);
        wide(status, 1);
        wide(new Label { Text = "Địa chỉ Tailscale", AutoSize = true }, 2);
        layout.Controls.Add(address, 0, 3); var copyAddress = new Button { Text = "Sao chép", AutoSize = true }; layout.Controls.Add(copyAddress, 1, 3);
        wide(new Label { Text = "Mã ghép nối", AutoSize = true }, 4);
        layout.Controls.Add(code, 0, 5); var copyCode = new Button { Text = "Sao chép", AutoSize = true }; layout.Controls.Add(copyCode, 1, 5);
        var reveal = new CheckBox { Text = "Hiện mã ghép nối", AutoSize = true }; wide(reveal, 6);
        reveal.CheckedChanged += (_, _) => code.UseSystemPasswordChar = !reveal.Checked;
        wide(viewOnly, 7);
        var actions = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, FlowDirection = FlowDirection.LeftToRight };
        var revoke = new Button { Text = "Ngắt phiên và đổi mã", AutoSize = true };
        actions.Controls.Add(toggle); actions.Controls.Add(revoke); wide(actions, 8);
        Controls.Add(layout);
        Shown += (_, _) => ClientSize = new Size(ClientSize.Width, Math.Min(layout.PreferredSize.Height, Screen.FromControl(this).WorkingArea.Height - 100));
        foreach (var button in new[] { copyAddress, copyCode, toggle, revoke })
        {
            button.FlatStyle = FlatStyle.Flat; button.FlatAppearance.BorderColor = Color.FromArgb(223, 221, 212);
            button.BackColor = Color.FromArgb(240, 238, 230); button.Padding = new Padding(5); button.Cursor = Cursors.Hand;
        }
        copyAddress.Click += (_, _) => { if (host.Url.Length > 0) Clipboard.SetText(host.Url); };
        copyCode.Click += (_, _) => { if (host.PairingCode.Length > 0) Clipboard.SetText(host.PairingCode); };
        toggle.Click += async (_, _) => await Action(async () => { if (host.IsRunning) host.Stop(); else await host.StartAsync(); });
        revoke.Click += async (_, _) => await Action(host.RevokeAsync);
        viewOnly.CheckedChanged += async (_, _) => { if (!rendering) await Action(() => host.SetPermissionAsync(!viewOnly.Checked)); };
        host.Changed += UpdateState; FormClosed += (_, _) => host.Changed -= UpdateState; UpdateState();
    }
    async Task Action(Func<Task> action)
    {
        try { await action(); } catch (Exception e) { MessageBox.Show(this, e.Message, "SuperCon", MessageBoxButtons.OK, MessageBoxIcon.Warning); UpdateState(); }
    }
    void UpdateState()
    {
        if (IsDisposed) return;
        if (InvokeRequired) { BeginInvoke(UpdateState); return; }
        rendering = true; address.Text = host.Url; code.Text = host.PairingCode; status.Text = host.Status;
        viewOnly.Checked = !host.AllowInput; toggle.Text = host.IsRunning ? "Dừng chia sẻ" : "Bật chia sẻ"; rendering = false;
    }
}
