# Pictures of the released launcher on the real Windows desktop: its window and
# its tray icon at 100% and 150% display scale, on a dark and a light taskbar.
# Run by .github/workflows/launcher-shots.yml after launcher-shots.mjs, in the
# folder that has it and playwright-core. Every scale is read back: a picture
# at another scale than its name says would prove nothing.
$ErrorActionPreference = 'Stop'
$out = $env:SHOT_OUT
$exe = (Get-ChildItem "$env:LOCALAPPDATA\Titan*\titan-desktop.exe" | Select-Object -First 1).FullName

Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class Desk {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int how);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr window, uint message, UIntPtr w, string l, uint flags, uint wait, out UIntPtr result);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(long point, uint flags);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint x, out uint y);
  [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags, out uint paths, out uint modes);
  [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags, ref uint paths, [Out] byte[] path, ref uint modes, [Out] byte[] mode, IntPtr topology);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo([In, Out] int[] packet);
  [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo([In] int[] packet);
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint action, int value, IntPtr data, uint flags);

  public static uint Dpi() {
    uint x, y;
    GetDpiForMonitor(MonitorFromPoint(0, 1), 0, out x, out y);
    return x;
  }

  // The scale slider of Windows' display settings: steps from the recommended one.
  public static string Scale(int step) {
    uint paths, modes;
    int sizes = GetDisplayConfigBufferSizes(2, out paths, out modes);
    byte[] path = new byte[Math.Max(1, paths) * 72], mode = new byte[Math.Max(1, modes) * 64];
    int query = sizes != 0 ? sizes : QueryDisplayConfig(2, ref paths, path, ref modes, mode, IntPtr.Zero);
    if (query == 0 && paths > 0) {
      int low = BitConverter.ToInt32(path, 0), high = BitConverter.ToInt32(path, 4), id = BitConverter.ToInt32(path, 8);
      int[] now = { -3, 32, low, high, id, 0, 0, 0 };
      int get = DisplayConfigGetDeviceInfo(now);
      if (get == 0) {
        int set = DisplayConfigSetDeviceInfo(new[] { -4, 24, low, high, id, step + now[5] });
        if (set == 0) return "display " + now[5] + ".." + now[7] + " set to " + (step + now[5]);
        query = set;
      } else query = get;
    }
    return "display error " + query + ", override " + SystemParametersInfo(0x9F, step, IntPtr.Zero, 3);
  }

  public static void ThemeChanged() {
    UIntPtr result;
    SendMessageTimeout((IntPtr)0xffff, 0x1A, UIntPtr.Zero, "ImmersiveColorSet", 2, 3000, out result);
  }
}
'@
[void][Desk]::SetThreadDpiAwarenessContext([IntPtr]-4)

function Set-Taskbar([string]$theme) {
  $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
  $light = [int]($theme -eq 'light')
  Set-ItemProperty $key SystemUsesLightTheme $light -Type DWord
  Set-ItemProperty $key AppsUseLightTheme $light -Type DWord
  [Desk]::ThemeChanged()
}

function Restart-Launcher {
  Get-Process titan-desktop -ErrorAction Ignore | Stop-Process -Force
  Start-Sleep 3
  Start-Process $exe
  Start-Sleep 12
}

# Windows keeps new tray icons behind the arrow; this is the switch in its
# taskbar settings. Explorer reads it when it starts.
function Show-TrayIcon {
  $icons = Get-ChildItem 'HKCU:\Control Panel\NotifyIconSettings' -ErrorAction Ignore |
    Where-Object { $_.GetValue('ExecutablePath') -match 'titan-desktop' }
  if (-not $icons) { throw 'Windows has no tray icon of the launcher' }
  $icons | ForEach-Object { Set-ItemProperty $_.PSPath IsPromoted 1 -Type DWord }
  Stop-Process -Name explorer -Force
  Start-Sleep 8
  if (-not (Get-Process explorer -ErrorAction Ignore)) { Start-Process explorer.exe; Start-Sleep 8 }
}

function Save-Part($screen, [Drawing.Rectangle]$part, [int]$zoom, [string]$name) {
  $part = [Drawing.Rectangle]::Intersect($part, [Drawing.Rectangle]::new(0, 0, $screen.Width, $screen.Height))
  $image = [Drawing.Bitmap]::new($part.Width * $zoom, $part.Height * $zoom)
  $pen = [Drawing.Graphics]::FromImage($image)
  $pen.InterpolationMode = 'NearestNeighbor'
  $pen.PixelOffsetMode = 'Half'
  $pen.DrawImage($screen, [Drawing.Rectangle]::new(0, 0, $image.Width, $image.Height), $part, 'Pixel')
  $image.Save("$out\$name.png")
}

Restart-Launcher
Show-TrayIcon
$cut = @()
foreach ($scale in 100, 150) {
  Write-Host "$scale%: $([Desk]::Scale(($scale - 100) / 25))"
  Start-Sleep 5
  $dpi = [Desk]::Dpi()
  if ($dpi -ne 96 * $scale / 100) { throw "the display is at $dpi dpi, not $scale%" }
  Restart-Launcher
  foreach ($theme in 'dark', 'light') {
    Set-Taskbar $theme
    node launcher-shots.mjs theme $theme
    if ($LASTEXITCODE -ne 0) { throw "the launcher did not turn $theme" }
    $window = (Get-Process titan-desktop | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1).MainWindowHandle
    [void][Desk]::ShowWindow($window, 9)
    [void][Desk]::SetForegroundWindow($window)
    # The launcher looks at the taskbar's theme every few seconds.
    Start-Sleep 10
    $screen = [Drawing.Bitmap]::new(1920, 1080)
    [Drawing.Graphics]::FromImage($screen).CopyFromScreen(0, 0, 0, 0, $screen.Size)
    $screen.Save("$out\desktop-$scale-$theme.png")
    $rect = [Desk+Rect]::new()
    [void][Desk]::GetWindowRect($window, [ref]$rect)
    # Where the launcher opened by itself: all of it above the taskbar
    # (Windows counts up to 10 px of unseen border at 100%).
    $free = 1080 - 48 * $scale / 100
    $border = $scale / 10
    Write-Host "window $($rect.Left),$($rect.Top) to $($rect.Right),$($rect.Bottom), free down to $free"
    if ($rect.Top -lt -$border -or $rect.Bottom -gt $free + $border) { $cut += "$scale% $theme" }
    Save-Part $screen ([Drawing.Rectangle]::FromLTRB($rect.Left, $rect.Top, $rect.Right, $rect.Bottom)) 1 "window-$scale-$theme"
    $wide = 3 * $scale
    $high = 48 * $scale / 100
    Save-Part $screen ([Drawing.Rectangle]::new(1920 - $wide, 1080 - $high, $wide, $high)) 4 "tray-$scale-$theme"
    Write-Host "$scale% $theme at $dpi dpi"
  }
}
if ($cut) { throw "the window does not fit the screen: $($cut -join ', ')" }
