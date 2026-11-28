# Cai tac vu "UC moi - may chu": chay an conhost --headless node shell/server.mjs, luc dang nhap + lap moi 5 phut, quyen thuong. Go: Unregister-ScheduledTask -TaskName 'UC moi - may chu'
# Tu song lai: RestartCount 999 / 1 phut bat truong hop tac vu bao loi; trigger lap 5 phut bat truong hop node bi kill (tac vu coi la "da xong" nen RestartCount khong chay).
# Chong chay trung: MultipleInstances=IgnoreNew + server.mjs tu thoat em neu cong 8420 da co UC moi. Tham so: [-KhongChay].
param([switch]$KhongChay)
$ErrorActionPreference = 'Stop'
$name = 'UC moi - may chu'
$node = (Get-Command node -ErrorAction Stop).Source
$server = Join-Path $PSScriptRoot 'server.mjs'
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" `
  -Argument ('--headless "{0}" "{1}"' -f $node, $server) -WorkingDirectory $PSScriptRoot
$tLogon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
# Bo -RepetitionDuration = lap vo thoi han (Windows 10+). Ban instance chay trung thi server.mjs tu thoat em ma 0.
$tLap = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 5)
$trigger = @($tLogon, $tLap)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -Priority 4
# Priority 4 = Normal: mac dinh 7 (BelowNormal) kem uu tien bo nho/IO thap -> khi may thieu RAM, may chu dung hinh hang phut (cho_he_thong, CPU ~0).
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings `
  -Description 'UC moi: may chu cuc bo 127.0.0.1:8420 (M2a)' -Force | Out-Null
"da cai tac vu: $name"
if (-not $KhongChay) { Start-ScheduledTask -TaskName $name; "da khoi dong: $name" }
