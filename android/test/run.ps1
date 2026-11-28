# Test logic thuan Java cua app (Motion, Sched) bang JDK tren may tinh.
$ErrorActionPreference = 'Stop'
$env:JAVA_HOME = 'D:\Android\jdk17'; $env:Path = "$env:JAVA_HOME\bin;$env:Path"
$here = $PSScriptRoot; $src = Join-Path (Split-Path $here) 'src\vn\uc\app\uc2'
$out = Join-Path (Split-Path $here) 'build\test'
Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory -Force $out | Out-Null
& javac --release 11 -encoding UTF-8 -d $out "$src\Motion.java" "$src\Sched.java" "$src\Queue.java" "$src\AlarmRule.java" "$here\LogicTest.java"; if ($LASTEXITCODE) { throw 'javac loi' }
& java -cp $out vn.uc.app.uc2.LogicTest; if ($LASTEXITCODE) { throw 'test hong' }
