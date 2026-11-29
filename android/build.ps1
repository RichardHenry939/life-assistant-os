$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot; $dist = Join-Path (Split-Path $here) 'dist'
$env:JAVA_HOME = 'D:\Android\jdk17'; $env:Path = "$env:JAVA_HOME\bin;$env:Path"
$env:ANDROID_HOME = 'D:\Android\Sdk'; $env:GRADLE_USER_HOME = 'D:\Android\gradle-home'
$gradle = 'D:\Android\gradle-9.9.2\bin\gradle.bat'
$ver = [regex]::Match((Get-Content "$here\build.gradle" -Raw), "versionName\s*=\s*'([^']+)'").Groups[1].Value
if (-not $ver) { throw 'Khong doc duoc versionName trong build.gradle' }
if ($ver -notmatch '^2\.\d\.\d$') { throw "versionName '$ver' sai dang 2.A.B (vd 2.0.21 -> 2.2.1)" }
$ks = "$here\keystore\uc2.p12"
if (-not (Test-Path $ks)) { throw "Thieu $ks" }
. "$here\cred.ps1"
$env:UC2_KS_PASS = [Uc2.Cred]::Read('uc2-apk-keystore')
if (-not $env:UC2_KS_PASS) { Remove-Item Env:UC2_KS_PASS -ErrorAction SilentlyContinue; throw 'Khong doc duoc Credential uc2-apk-keystore' }
try {
    Push-Location $here
    & $gradle --no-daemon --console=plain -q assembleRelease
    if ($LASTEXITCODE) { throw 'gradle loi' }
} finally { Pop-Location; Remove-Item Env:UC2_KS_PASS -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force $dist | Out-Null
$apk = "$dist\uc2-$ver.apk"
Copy-Item "$here\build-gradle\outputs\apk\release\uc2-release.apk" $apk -Force
Write-Host ("Da build: $apk ({0:N0} KB)" -f ((Get-Item $apk).Length / 1KB))
