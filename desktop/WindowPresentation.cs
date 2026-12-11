using Microsoft.Web.WebView2.WinForms;

namespace SuperCon.Desktop;

/// <summary>Native full screen mirrors the viewer without adding another toolbar.</summary>
internal sealed class WindowPresentation
{
    Rectangle savedBounds;
    FormWindowState savedState;
    bool fullScreen;
    public WindowPresentation(Form window, WebView2 web)
    {
        web.CoreWebView2.ContainsFullScreenElementChanged += (_, _) =>
        {
            if (web.CoreWebView2.ContainsFullScreenElement == fullScreen) return;
            fullScreen = !fullScreen;
            if (fullScreen)
            {
                savedBounds = window.WindowState == FormWindowState.Normal ? window.Bounds : window.RestoreBounds; savedState = window.WindowState;
                var screen = Screen.FromControl(window).Bounds;
                window.WindowState = FormWindowState.Normal; window.FormBorderStyle = FormBorderStyle.None; window.Bounds = screen;
            }
            else
            {
                window.FormBorderStyle = FormBorderStyle.Sizable; window.WindowState = FormWindowState.Normal;
                window.Bounds = savedBounds; window.WindowState = savedState;
            }
        };
    }
}
