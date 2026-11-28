// Vỏ cửa sổ LifeAOS (Life Assistant OS; thư mục/tác vụ nội bộ vẫn mang tên uc): chỉ hiển thị http://127.0.0.1:8420 trong WebView2, không tự chạy máy chủ node.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace UcMoi;

static class Program
{
    const string MutexName = @"Local\UC-moi-desktop";
    const string ShowEventName = @"Local\UC-moi-desktop-show";

    [STAThread]
    static void Main()
    {
        using var mutex = new Mutex(true, MutexName, out bool first);
        if (!first)
        {
            try { EventWaitHandle.OpenExisting(ShowEventName).Set(); } catch { }
            return;
        }
        using var showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ShowEventName);
        ApplicationConfiguration.Initialize();
        var form = new MainForm();
        var t = new Thread(() =>
        {
            while (true)
            {
                showEvent.WaitOne();
                try { form.BeginInvoke(form.ShowFront); } catch { return; }
            }
        }) { IsBackground = true };
        t.Start();
        Application.Run(form);
    }
}

sealed class MainForm : Form
{
    static readonly string Origin = Environment.GetEnvironmentVariable("UC_URL") ?? "http://127.0.0.1:8420";
    readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(0xf5, 0xf7, 0xfa) };
    readonly NotifyIcon tray = new();
    readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(3) };
    bool quitting;
    bool loaded;

    public MainForm()
    {
        Text = "LifeAOS";
        using (var s = typeof(MainForm).Assembly.GetManifestResourceStream("uc.ico")) Icon = new Icon(s);
        StartPosition = FormStartPosition.CenterScreen;
        var wa = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(wa.Width * 85 / 100, wa.Height * 88 / 100);
        MinimumSize = new Size(720, 480);
        Controls.Add(web);

        var menu = new ContextMenuStrip();
        menu.Items.Add("Mở LifeAOS", null, (_, _) => ShowFront());
        menu.Items.Add("Tải lại", null, (_, _) => { ShowFront(); if (loaded) web.CoreWebView2?.Reload(); });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Thoát (máy chủ nền vẫn chạy)", null, (_, _) => { quitting = true; Close(); });
        tray.Icon = Icon;
        tray.Text = "LifeAOS";
        tray.ContextMenuStrip = menu;
        tray.Visible = true;
        tray.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) ShowFront(); };

        Load += async (_, _) => await InitAsync();
    }

    public void ShowFront()
    {
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        BringToFront();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!quitting && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            Hide();
            return;
        }
        tray.Visible = false;
        base.OnFormClosing(e);
    }

    async Task InitAsync()
    {
        // Dữ liệu WebView2 để cạnh exe (ổ D), không để mặc định ở %LOCALAPPDATA% ổ C.
        var dataDir = Path.Combine(AppContext.BaseDirectory, "webview2-data");
        var env = await CoreWebView2Environment.CreateAsync(null, dataDir);
        await web.EnsureCoreWebView2Async(env);
        var core = web.CoreWebView2;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreDevToolsEnabled = true;
        core.Settings.IsZoomControlEnabled = true;
        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            if (e.Uri.StartsWith(Origin)) core.Navigate(e.Uri);
            else OpenExternal(e.Uri);
        };
        core.NavigationStarting += (_, e) =>
        {
            if (e.Uri.StartsWith(Origin) || e.Uri.StartsWith("data:") || e.Uri.StartsWith("about:")) return;
            e.Cancel = true;
            OpenExternal(e.Uri);
        };
        core.NavigationCompleted += (_, e) => { if (!e.IsSuccess && loaded) _ = WaitAndLoad(); };
        await WaitAndLoad();
    }

    async Task WaitAndLoad()
    {
        loaded = false;
        bool shownWait = false;
        for (int i = 0; ; i++)
        {
            if (await ServerUp()) break;
            if (!shownWait) { web.CoreWebView2.NavigateToString(WaitPage()); shownWait = true; }
            await Task.Delay(3000);
        }
        loaded = true;
        web.CoreWebView2.Navigate(Origin + "/");
    }

    async Task<bool> ServerUp()
    {
        try { using var r = await http.GetAsync(Origin + "/api/health"); return r.IsSuccessStatusCode; }
        catch { return false; }
    }

    static void OpenExternal(string uri)
    {
        if (!(uri.StartsWith("http://") || uri.StartsWith("https://") || uri.StartsWith("mailto:"))) return;
        try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); } catch { }
    }

    static string WaitPage() => """
        <!doctype html><html lang="vi"><meta charset="utf-8"><title>LifeAOS</title>
        <style>
        html,body{height:100%;margin:0;background:#f5f7fa;color:#1b2433;font:15px 'Segoe UI',system-ui,sans-serif}
        @media (prefers-color-scheme:dark){html,body{background:#131a26;color:#e9edf4}}
        .b{height:100%;display:grid;place-items:center;text-align:center}
        .l{font:800 44px 'Bricolage Grotesque','Segoe UI',sans-serif;color:#2d55c8;letter-spacing:-1px}
        .d{width:28px;height:28px;margin:18px auto;border:3px solid #2d55c855;border-top-color:#2d55c8;border-radius:50%;animation:s 1s linear infinite}
        @keyframes s{to{transform:rotate(360deg)}} p{margin:4px;opacity:.75}
        </style><div class="b"><div><div class="l">LifeAOS</div><div class="d"></div>
        <p><b>Đang chờ máy chủ LifeAOS…</b></p>
        <p>Máy chủ nền chạy bằng tác vụ “UC moi - may chu”. Cửa sổ tự mở khi máy chủ lên.</p></div></div>
        """;
}
