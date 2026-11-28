# Doc chu khung phu de truc tiep (Teams / Google Meet / Zoom, app + trinh duyet) qua UI Automation; in 1 dong JSON {nenTang,text} hoac rong.
# Chi doc chu BEN TRONG khung phu de (bo nut ten nguoi noi); khong doc chat, khong chup anh. -FakeTree <tep json>: chay cung luat tren cay gia (test).
# -TreatAsTeams <ten tien trinh>: coi tien trinh do la Teams (chi de thu bang cua so gia lap).
param([string]$FakeTree = '', [int]$MaxRegionNodes = 600, [string]$TreatAsTeams = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$BROWSERS = @('chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi')
# Ten khung phu de (so khop dung ca chuoi, khong phan biet hoa thuong) -> "Turn on captions" (nut bat) khong khop.
$REGION_NAMES = @('Live captions', 'Captions', 'Closed captions', 'Live Transcript', 'Subtitles',
  "Ph$([char]0x1EE5) $([char]0x0111)$([char]0x1EC1)", "Ph$([char]0x1EE5) $([char]0x0111)$([char]0x1EC1) tr$([char]0x1EF1)c ti$([char]0x1EBF)p")
$REGION_IDS = @('closed-captions-renderer', 'closed-captions-v2-items-renderer', 'live-captions', 'captions-region')
$NOT_REGION_TYPES = @('Button', 'CheckBox', 'MenuItem', 'ListItem', 'TabItem', 'Hyperlink', 'SplitButton')
# Nut ten nguoi noi / anh dai dien trong khung phu de: bo ca nhanh.
$SPEAKER_RE = '(?i)author|speaker|display-?name|avatar|persona|participant'

function Get-Platform([string]$proc, [string]$title) {
  $p = "$proc".ToLowerInvariant()
  if ($TreatAsTeams -ne '' -and $p -eq $TreatAsTeams.ToLowerInvariant()) { return 'teams' }
  if ($p -eq 'ms-teams' -or $p -eq 'teams' -or $p -eq 'msteams') { return 'teams' }
  if ($p -eq 'zoom') { return 'zoom' }
  if ($BROWSERS -contains $p) {
    if ($title -match 'Microsoft Teams') { return 'teams' }
    if ($title -match 'Google Meet|^Meet\b|meet\.google\.com') { return 'meet' }
    if ($title -match 'Zoom') { return 'zoom' }
  }
  return $null
}

function Test-Region($p) {
  if ($NOT_REGION_TYPES -contains $p.type) { return $false }
  foreach ($n in $REGION_NAMES) { if ("$($p.name)".Trim() -ieq $n) { return $true } }
  foreach ($i in $REGION_IDS) { if ("$($p.aid)" -ieq $i) { return $true } }
  return $false
}

# ---- Bo chuyen: cay gia (hashtable tu JSON) hoac AutomationElement that ----
$script:FAKE = $FakeTree -ne ''
if (-not $script:FAKE) {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  # Ten bien khong phan biet hoa thuong: dung $W se bi vong "foreach ($w ...)" ghi de.
  $script:UiaWalker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
}
function Get-Props($n) {
  if ($script:FAKE) { return @{ name = "$($n.name)"; aid = "$($n.automationId)"; cls = "$($n.className)"; type = "$($n.controlType)" } }
  $c = $n.Current
  return @{ name = "$($c.Name)"; aid = "$($c.AutomationId)"; cls = "$($c.ClassName)"; type = ("$($c.ControlType.ProgrammaticName)" -replace '^ControlType\.', '') }
}
function Get-Kids($n) {
  if ($script:FAKE) { if ($n.children) { return @($n.children) } else { return @() } }
  $out = New-Object System.Collections.ArrayList
  $k = $script:UiaWalker.GetFirstChild($n)
  while ($k -ne $null) { [void]$out.Add($k); $k = $script:UiaWalker.GetNextSibling($k) }
  return $out
}

function Get-RegionText($region) {
  $lines = New-Object System.Collections.ArrayList
  $seen = 0
  # Duyet theo thu tu tai lieu: day nguoc con vao ngan xep.
  $stack = New-Object System.Collections.Stack
  $kids = @(Get-Kids $region); for ($i = $kids.Count - 1; $i -ge 0; $i--) { $stack.Push($kids[$i]) }
  while ($stack.Count -gt 0 -and $seen -lt $MaxRegionNodes) {
    $n = $stack.Pop(); $seen++
    $p = Get-Props $n
    if ("$($p.aid) $($p.cls)" -match $SPEAKER_RE) { continue }
    if ($p.type -eq 'Text' -and "$($p.name)".Trim() -ne '') { [void]$lines.Add(("$($p.name)" -replace '\s+', ' ').Trim()) }
    $kids = @(Get-Kids $n); for ($i = $kids.Count - 1; $i -ge 0; $i--) { $stack.Push($kids[$i]) }
  }
  return ($lines -join "`n")
}

function Find-Regions($root) {
  if ($script:FAKE) {
    $out = New-Object System.Collections.ArrayList
    $q = New-Object System.Collections.Queue; $q.Enqueue($root)
    while ($q.Count -gt 0) { $n = $q.Dequeue(); if (Test-Region (Get-Props $n)) { [void]$out.Add($n) }; foreach ($k in @(Get-Kids $n)) { $q.Enqueue($k) } }
    return $out
  }
  # Loc phia nha cung cap (nhanh hon duyet tung nut qua tien trinh khac), roi ap dung Test-Region nhu cay gia.
  $AE = [System.Windows.Automation.AutomationElement]
  $conds = @()
  foreach ($n in $REGION_NAMES) { $conds += New-Object System.Windows.Automation.PropertyCondition($AE::NameProperty, $n, [System.Windows.Automation.PropertyConditionFlags]::IgnoreCase) }
  foreach ($i in $REGION_IDS) { $conds += New-Object System.Windows.Automation.PropertyCondition($AE::AutomationIdProperty, $i) }
  $or = New-Object System.Windows.Automation.OrCondition(, [System.Windows.Automation.Condition[]]$conds)
  $found = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $or)
  return @($found | Where-Object { Test-Region (Get-Props $_) })
}

function Get-Windows {
  if ($script:FAKE) {
    $doc = Get-Content -LiteralPath $FakeTree -Raw -Encoding UTF8 | ConvertFrom-Json
    return @($doc.windows | ForEach-Object { @{ proc = "$($_.process)"; title = "$($_.title)"; root = $_.root } })
  }
  $names = @{}; foreach ($pr in Get-Process) { $names[[int]$pr.Id] = $pr.ProcessName }
  $out = New-Object System.Collections.ArrayList
  foreach ($w in @(Get-Kids ([System.Windows.Automation.AutomationElement]::RootElement))) {
    try { [void]$out.Add(@{ proc = "$($names[[int]$w.Current.ProcessId])"; title = "$($w.Current.Name)"; root = $w }) } catch {}
  }
  return $out
}

try {
  foreach ($w in @(Get-Windows)) {
    $plat = Get-Platform $w.proc $w.title
    if (-not $plat) { continue }
    foreach ($r in @(Find-Regions $w.root)) {
      $t = Get-RegionText $r
      if ($t.Trim() -ne '') {
        Write-Output (@{ nenTang = $plat; text = $t } | ConvertTo-Json -Compress)
        exit 0
      }
    }
  }
  exit 0
} catch {
  [Console]::Error.WriteLine("caption-scan: $($_.Exception.Message)")
  exit 2
}
