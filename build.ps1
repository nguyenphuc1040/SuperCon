$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (Test-Path '.tools\cargo\bin\cargo.exe') {
    $env:RUSTUP_HOME = Join-Path $PSScriptRoot '.tools\rustup'
    $env:CARGO_HOME = Join-Path $PSScriptRoot '.tools\cargo'
    $env:PATH = (Join-Path $PSScriptRoot '.tools\rustup\toolchains\stable-x86_64-pc-windows-gnu\lib\rustlib\x86_64-pc-windows-gnu\bin\self-contained') + ';' + $env:PATH
    if (Test-Path '.tools\w64devkit\bin\gcc.exe') {
        $env:PATH = (Join-Path $PSScriptRoot '.tools\w64devkit\bin') + ';' + $env:PATH
        $env:CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER = Join-Path $PSScriptRoot '.tools\rustup\toolchains\stable-x86_64-pc-windows-gnu\lib\rustlib\x86_64-pc-windows-gnu\bin\self-contained\x86_64-w64-mingw32-gcc.exe'
    }
    & .\.tools\cargo\bin\cargo.exe build --release --locked
} else { cargo build --release --locked }
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
New-Item -ItemType Directory -Force dist | Out-Null
Copy-Item target\release\supercon.exe dist\SuperCon.exe
Copy-Item README.md dist\README.md
$ffmpeg = Get-ChildItem (Join-Path $PSScriptRoot '.tools\ffmpeg') -Recurse -Filter ffmpeg.exe | Select-Object -First 1
if (Test-Path '.tools\ffmpeg-stable') { $ffmpeg = Get-ChildItem '.tools\ffmpeg-stable' -Recurse -Filter ffmpeg.exe | Select-Object -First 1 }
if ($ffmpeg) {
    Copy-Item $ffmpeg.FullName dist\ffmpeg.exe
    $license = Get-ChildItem $ffmpeg.Directory.Parent.FullName -Filter 'LICENSE*' | Select-Object -First 1
    Copy-Item $license.FullName dist\FFmpeg-LICENSE.txt
}
Write-Host 'Ready: dist\SuperCon.exe'

