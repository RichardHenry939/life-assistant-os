# Sinh bieu tuong "UC moi": logo cu + nhan tron "2" mau cam (nam trong vung an toan cua adaptive icon).
#   powershell -ExecutionPolicy Bypass -File make-icon.ps1
Add-Type -AssemblyName System.Drawing
$here = $PSScriptRoot

function Add-Badge([string]$src, [string]$dst, [double]$cx, [double]$cy, [double]$r) {
    $img = [System.Drawing.Image]::FromFile($src)
    $bm = New-Object System.Drawing.Bitmap $img.Width, $img.Height
    $g = [System.Drawing.Graphics]::FromImage($bm)
    $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
    $g.DrawImage($img, 0, 0, $img.Width, $img.Height)
    $img.Dispose()
    $w = $bm.Width; $R = $r * $w; $x = $cx * $w - $R; $y = $cy * $w - $R
    $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 0xF2, 0x8C, 0x28))), $x, $y, 2 * $R, 2 * $R)
    $g.DrawEllipse((New-Object System.Drawing.Pen ([System.Drawing.Color]::White), ($w * 0.012)), $x, $y, 2 * $R, 2 * $R)
    $font = New-Object System.Drawing.Font 'Segoe UI', ([single]($R * 1.25)), ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
    $fmt = New-Object System.Drawing.StringFormat; $fmt.Alignment = 'Center'; $fmt.LineAlignment = 'Center'
    $g.DrawString('2', $font, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF $x, ($y + $R * 0.04), (2 * $R), (2 * $R)), $fmt)
    $g.Dispose()
    $bm.Save($dst, [System.Drawing.Imaging.ImageFormat]::Png); $bm.Dispose()
}

$orig = 'D:\Tools\university-copilot\android\res'
Add-Badge "$orig\drawable-nodpi\uc_fg.png" "$here\res\drawable-nodpi\uc_fg.png" 0.64 0.64 0.11
Add-Badge "$orig\mipmap-xxxhdpi\ic_launcher.png" "$here\res\mipmap-xxxhdpi\ic_launcher.png" 0.72 0.72 0.2
Write-Host 'Da sinh bieu tuong UC moi.'
