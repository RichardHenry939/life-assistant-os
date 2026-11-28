# Dong goi uc.ico tu PNG logo LifeAOS trong ui\assets\icon (icon-<n>.png). Thieu co nao thi bo co do.
$src = Join-Path $PSScriptRoot '..\ui\assets\icon'
$out = Join-Path $PSScriptRoot 'uc.ico'
$sizes = 16, 24, 32, 48, 64, 128, 256 | Where-Object { Test-Path (Join-Path $src "icon-$_.png") }
if (-not $sizes) { throw "khong thay icon-<n>.png trong $src" }
$pngs = foreach ($s in $sizes) { , [IO.File]::ReadAllBytes((Join-Path $src "icon-$s.png")) }
$fs = [IO.File]::Create($out); $bw = New-Object IO.BinaryWriter $fs
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$sizes.Count)
$off = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]; $b = if ($s -ge 256) { 0 } else { $s }
  $bw.Write([byte]$b); $bw.Write([byte]$b); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([uint16]1); $bw.Write([uint16]32); $bw.Write([uint32]$pngs[$i].Length); $bw.Write([uint32]$off)
  $off += $pngs[$i].Length
}
foreach ($d in $pngs) { $bw.Write($d) }
$bw.Close()
"ok $out ($($sizes -join ','))"
