# Goi connector UC moi tu may: powershell -File goi.ps1 <ten_cong_cu>. Khoa doc tu .connector-url.txt, khong in ra.
param([Parameter(Mandatory)][string]$Tool)
$url = (Get-Content (Join-Path $PSScriptRoot '.connector-url.txt') -TotalCount 1).Trim()
$body = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"' + $Tool + '","arguments":{}}}'
$r = Invoke-RestMethod -Method Post -Uri $url -ContentType 'application/json' -Body $body -TimeoutSec 60
"goi luc " + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')
$r.result.content[0].text
