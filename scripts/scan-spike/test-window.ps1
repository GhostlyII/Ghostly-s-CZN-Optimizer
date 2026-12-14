# A controlled test window for the scanner: a borderless, topmost window at a given screen position
# (physical pixels) showing either one saved game screenshot at its exact pixel size, or a blank
# surface of -Width x -Height. Writes its window handle to a file and closes itself after a few seconds.
# With -LogFile it records every mouse press and release it receives, in client pixels ("down x y" /
# "up x y"), so input tests can check exactly where clicks and drags landed. Never touches the game.
#   powershell -NoProfile -ExecutionPolicy Bypass -File test-window.ps1 -Image <png> -X <x> -Y <y> -HandleFile <file> [-Seconds <n>]
#   powershell ... -File test-window.ps1 -Width 800 -Height 600 -X <x> -Y <y> -HandleFile <file> -LogFile <file>
# (named parameters: a negative position would otherwise be read as a parameter name)
param([string]$Image = '', [int]$Width = 800, [int]$Height = 600, [int]$X, [int]$Y, [string]$HandleFile, [string]$LogFile = '', [int]$Seconds = 60)
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class Dpi {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
}
'@
[void][Dpi]::SetProcessDpiAwarenessContext([IntPtr](-4))  # per-monitor v2: positions and sizes in physical pixels
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
if ($Image) { $bmp = [System.Drawing.Image]::FromFile($Image) }
else {
  $bmp = New-Object System.Drawing.Bitmap($Width, $Height)
  $g = [System.Drawing.Graphics]::FromImage($bmp); $g.Clear([System.Drawing.Color]::FromArgb(40, 44, 52)); $g.Dispose()
}
$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.Text = 'CZNO scanner test window'
$form.Location = New-Object System.Drawing.Point($X, $Y)
$form.ClientSize = New-Object System.Drawing.Size($bmp.Width, $bmp.Height)
$pic = New-Object System.Windows.Forms.PictureBox
$pic.Dock = 'Fill'
$pic.SizeMode = 'Normal'
$pic.Image = $bmp
$form.Controls.Add($pic)
if ($LogFile) {
  $pic.Add_MouseDown({ param($s, $e) Add-Content -Path $LogFile -Value "down $($e.X) $($e.Y)" -Encoding ascii })
  $pic.Add_MouseUp({ param($s, $e) Add-Content -Path $LogFile -Value "up $($e.X) $($e.Y)" -Encoding ascii })
}
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = $Seconds * 1000
$timer.Add_Tick({ $form.Close() })
$form.Add_Shown({
  $form.Activate(); [void][Dpi]::SetForegroundWindow($form.Handle)
  Set-Content -Path $HandleFile -Value $form.Handle.ToInt64() -Encoding ascii
  $timer.Start()
})
[System.Windows.Forms.Application]::Run($form)
