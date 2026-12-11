$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
& .\build.ps1
dotnet publish desktop\SuperCon.Desktop.csproj -c Release -r win-x64 --self-contained true -p:EnableSourceControlManagerQueries=false -p:EnableSourceLink=false -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o dist\Desktop
if ($LASTEXITCODE -ne 0) { throw 'Desktop publish failed' }
Copy-Item dist\SuperCon.exe,dist\ffmpeg.exe,dist\FFmpeg-LICENSE.txt,README.md dist\Desktop
if (Test-Path THIRD-PARTY.md) { Copy-Item THIRD-PARTY.md dist\Desktop }
if (Test-Path UI-ARCHITECTURE.md) { Copy-Item UI-ARCHITECTURE.md dist\Desktop }
Write-Host 'Desktop ready: dist\Desktop\SuperCon.Desktop.exe'
