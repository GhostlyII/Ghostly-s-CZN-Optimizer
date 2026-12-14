# CZNO Optimizer window helper (used only by the opt-in storage scan).
#
# Started by the app with: powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File win-helper.ps1
# (the execution-policy switch applies to this one process only; no system setting is changed).
# Reads one JSON request per line on stdin and writes one JSON reply per line on stdout.
#
# What it can do, and nothing else:
#   foreground  - describe the window in front (handle, title, process name, client area, elevation)
#   window      - describe a window by handle
#   input       - time of the last keyboard/mouse input anywhere, and the cursor position (to pause the scan)
#   click       - one left click at a screen point, only if that window is in front and the point is inside it
#   drag        - press, glide and release between two points inside that window (scrolls a list)
#   self        - whether this helper (and so the app) runs as administrator
# It never reads the game's memory, never touches its files and never sends anything over the network.

$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class CznoWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public MOUSEINPUT mi; }

  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO i);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern IntPtr SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] static extern uint GetTickCount();
  [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr t);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr t, int cls, out int info, int len, out int ret);

  // Physical pixels everywhere, matching the screen capture.
  public static void Init() { SetProcessDpiAwarenessContext(new IntPtr(-4)); }

  public static long Foreground() { return GetForegroundWindow().ToInt64(); }

  public static bool Exists(long h) { return IsWindow(new IntPtr(h)); }
  public static bool Minimized(long h) { return IsIconic(new IntPtr(h)); }

  public static string Title(long h) {
    var sb = new StringBuilder(512);
    GetWindowText(new IntPtr(h), sb, 512);
    return sb.ToString();
  }

  public static uint Pid(long h) { uint pid; GetWindowThreadProcessId(new IntPtr(h), out pid); return pid; }

  public static string ProcessName(uint pid) {
    try { return Process.GetProcessById((int)pid).ProcessName; } catch { return ""; }
  }

  /// Client area in screen pixels: x, y, width, height.
  public static int[] Client(long h) {
    RECT r; var p = new POINT();
    if (!GetClientRect(new IntPtr(h), out r) || !ClientToScreen(new IntPtr(h), ref p)) return new int[] { 0, 0, 0, 0 };
    return new int[] { p.X, p.Y, r.Right - r.Left, r.Bottom - r.Top };
  }

  /// "yes", "no", or "unknown" (Windows refused to say, which usually means it runs as administrator).
  public static string Elevated(uint pid) {
    IntPtr proc = OpenProcess(0x1000 /* QUERY_LIMITED_INFORMATION */, false, pid);
    if (proc == IntPtr.Zero) return "unknown";
    try {
      IntPtr tok;
      if (!OpenProcessToken(proc, 0x0008 /* TOKEN_QUERY */, out tok)) return "unknown";
      try {
        int elevated, len;
        if (!GetTokenInformation(tok, 20 /* TokenElevation */, out elevated, 4, out len)) return "unknown";
        return elevated != 0 ? "yes" : "no";
      } finally { CloseHandle(tok); }
    } finally { CloseHandle(proc); }
  }

  public static uint SelfPid() { return (uint)Process.GetCurrentProcess().Id; }

  public static uint LastInput() {
    var i = new LASTINPUTINFO(); i.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
    GetLastInputInfo(ref i);
    return i.dwTime;
  }
  public static uint Now() { return GetTickCount(); }
  public static int[] Cursor() { POINT p; GetCursorPos(out p); return new int[] { p.X, p.Y }; }

  /// One left click at screen point (x, y). Refuses unless window h is in front and the point is inside its client area.
  public static string Click(long h, int x, int y) {
    if (GetForegroundWindow().ToInt64() != h) return "not-foreground";
    int[] c = Client(h);
    if (x < c[0] || y < c[1] || x >= c[0] + c[2] || y >= c[1] + c[3]) return "outside";
    if (!SetCursorPos(x, y)) return "cursor-failed";
    Thread.Sleep(40);
    var down = new INPUT(); down.type = 0; down.mi.dwFlags = 0x0002; /* LEFTDOWN */
    var up = new INPUT(); up.type = 0; up.mi.dwFlags = 0x0004; /* LEFTUP */
    int size = Marshal.SizeOf(typeof(INPUT));
    if (SendInput(1, new INPUT[] { down }, size) != 1) return "blocked";
    Thread.Sleep(60);
    if (SendInput(1, new INPUT[] { up }, size) != 1) return "blocked";
    Thread.Sleep(30);
    return "ok";
  }

  /// Press at (x1, y1), glide to (x2, y2), hold still, release: scrolls a list the way a finger would.
  /// Same checks as Click for both points. Holding still before releasing stops the list from flinging on.
  public static string Drag(long h, int x1, int y1, int x2, int y2) {
    if (GetForegroundWindow().ToInt64() != h) return "not-foreground";
    int[] c = Client(h);
    if (x1 < c[0] || y1 < c[1] || x1 >= c[0] + c[2] || y1 >= c[1] + c[3]) return "outside";
    if (x2 < c[0] || y2 < c[1] || x2 >= c[0] + c[2] || y2 >= c[1] + c[3]) return "outside";
    if (!SetCursorPos(x1, y1)) return "cursor-failed";
    Thread.Sleep(40);
    var down = new INPUT(); down.type = 0; down.mi.dwFlags = 0x0002; /* LEFTDOWN */
    var up = new INPUT(); up.type = 0; up.mi.dwFlags = 0x0004; /* LEFTUP */
    int size = Marshal.SizeOf(typeof(INPUT));
    if (SendInput(1, new INPUT[] { down }, size) != 1) return "blocked";
    Thread.Sleep(120);
    const int steps = 30;
    for (int i = 1; i <= steps; i++) {
      SetCursorPos(x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps);
      Thread.Sleep(20);
    }
    Thread.Sleep(350);
    if (SendInput(1, new INPUT[] { up }, size) != 1) return "blocked";
    Thread.Sleep(30);
    return "ok";
  }
}
'@

[CznoWin]::Init()

function Describe([long]$h) {
  if (-not [CznoWin]::Exists($h)) { return [pscustomobject]@{ hwnd = "$h"; exists = $false } }
  $procId = [CznoWin]::Pid($h)
  $c = [CznoWin]::Client($h)
  [pscustomobject]@{
    hwnd = "$h"
    exists = $true
    title = [CznoWin]::Title($h)
    pid = $procId
    process = [CznoWin]::ProcessName($procId)
    minimized = [CznoWin]::Minimized($h)
    client = [pscustomobject]@{ x = $c[0]; y = $c[1]; width = $c[2]; height = $c[3] }
    elevated = [CznoWin]::Elevated($procId)
  }
}

[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $id = $null
  try {
    $req = $line | ConvertFrom-Json
    $id = $req.id
    switch ($req.cmd) {
      'foreground' { $result = Describe ([CznoWin]::Foreground()) }
      'window' { $result = Describe ([long]$req.hwnd) }
      'input' {
        $cur = [CznoWin]::Cursor()
        $result = [pscustomobject]@{ lastInput = [CznoWin]::LastInput(); now = [CznoWin]::Now(); cursor = [pscustomobject]@{ x = $cur[0]; y = $cur[1] } }
      }
      'click' {
        $status = [CznoWin]::Click([long]$req.hwnd, [int]$req.x, [int]$req.y)
        $result = [pscustomobject]@{ status = $status; lastInput = [CznoWin]::LastInput() }
      }
      'drag' {
        $status = [CznoWin]::Drag([long]$req.hwnd, [int]$req.x1, [int]$req.y1, [int]$req.x2, [int]$req.y2)
        $result = [pscustomobject]@{ status = $status; lastInput = [CznoWin]::LastInput() }
      }
      'self' {
        $result = [pscustomobject]@{ elevated = [CznoWin]::Elevated([CznoWin]::SelfPid()) }
      }
      default { throw "Unknown command." }
    }
    $out = [pscustomobject]@{ id = $id; ok = $true; result = $result } | ConvertTo-Json -Compress -Depth 5
  } catch {
    $out = [pscustomobject]@{ id = $id; ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
  }
  [Console]::Out.WriteLine($out)
  [Console]::Out.Flush()
}
