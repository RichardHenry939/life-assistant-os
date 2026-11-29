$ErrorActionPreference = 'Stop'
$sdk = 'D:\Android\Sdk'; $bt = "$sdk\build-tools\35.0.0"; $jar = "$sdk\platforms\android-35\android.jar"
$env:JAVA_HOME = 'D:\Android\jdk17'; $env:Path = "$env:JAVA_HOME\bin;$env:Path"
$here = $PSScriptRoot; $out = Join-Path $here 'build'; $dist = Join-Path (Split-Path $here) 'dist'
$ver = ([xml](Get-Content "$here\AndroidManifest.xml" -Raw -Encoding UTF8)).manifest.versionName
Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$out\gen", "$out\classes", "$out\dex", $dist | Out-Null

& "$bt\aapt2.exe" compile --dir "$here\res" -o "$out\res.zip"; if ($LASTEXITCODE) { throw 'aapt2 compile loi' }
& "$bt\aapt2.exe" link -I $jar --manifest "$here\AndroidManifest.xml" -A "$here\assets" -o "$out\base.apk" --java "$out\gen" "$out\res.zip" --auto-add-overlay
if ($LASTEXITCODE) { throw 'aapt2 link loi' }

$src = @(Get-ChildItem "$here\src", "$out\gen" -Recurse -Filter *.java | ForEach-Object FullName)
& javac --release 11 -encoding UTF-8 -nowarn -cp $jar -d "$out\classes" @src; if ($LASTEXITCODE) { throw 'javac loi' }
$cls = @(Get-ChildItem "$out\classes" -Recurse -Filter *.class | ForEach-Object FullName)
& "$bt\d8.bat" --min-api 26 --lib $jar --output "$out\dex" @cls; if ($LASTEXITCODE) { throw 'd8 loi' }

Copy-Item "$out\base.apk" "$out\unsigned.apk"
Push-Location "$out\dex"; & jar uf "$out\unsigned.apk" classes.dex; Pop-Location
& "$bt\zipalign.exe" -f -p 4 "$out\unsigned.apk" "$out\aligned.apk"; if ($LASTEXITCODE) { throw 'zipalign loi' }

. "$here\cred.ps1"
$ks = "$here\keystore\uc2.p12"; $target = 'uc2-apk-keystore'
if (-not (Test-Path $ks)) {
    if ($null -ne [Uc2.Cred]::Read($target)) { throw "Co Credential $target nhung thieu $ks" }
    $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    $env:UC2_KS_PASS = [Convert]::ToBase64String($b).TrimEnd('=').Replace('+', '-').Replace('/', '_')
    New-Item -ItemType Directory -Force "$here\keystore" | Out-Null
    & keytool -genkeypair -keystore $ks -storetype PKCS12 -storepass:env UC2_KS_PASS -keypass:env UC2_KS_PASS -alias uc2 `
        -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=UC moi' | Out-Null
    if ($LASTEXITCODE) { Remove-Item Env:UC2_KS_PASS; throw 'keytool loi' }
    [Uc2.Cred]::Write($target, 'uc2', $env:UC2_KS_PASS)
    Write-Host 'Da tao keystore moi va cat mat khau vao Credential Manager.'
}
$env:UC2_KS_PASS = [Uc2.Cred]::Read($target)
if (-not $env:UC2_KS_PASS) { Remove-Item Env:UC2_KS_PASS -ErrorAction SilentlyContinue; throw "Khong doc duoc Credential $target" }
$apk = "$dist\uc2-$ver.apk"
try {
    & "$bt\apksigner.bat" sign --ks $ks --ks-pass env:UC2_KS_PASS --ks-key-alias uc2 --v4-signing-enabled false --out $apk "$out\aligned.apk"
    if ($LASTEXITCODE) { throw 'apksigner loi' }
} finally { Remove-Item Env:UC2_KS_PASS -ErrorAction SilentlyContinue }
Write-Host ("Da build: $apk ({0:N0} KB)" -f ((Get-Item $apk).Length / 1KB))
