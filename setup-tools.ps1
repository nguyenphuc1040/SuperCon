$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$toolsRoot = Join-Path $PSScriptRoot '.tools'
New-Item -ItemType Directory -Force $toolsRoot | Out-Null
$env:RUSTUP_HOME = Join-Path $toolsRoot 'rustup'
$env:CARGO_HOME = Join-Path $toolsRoot 'cargo'
if (!(Test-Path '.tools\cargo\bin\cargo.exe')) {
    Invoke-WebRequest https://win.rustup.rs/x86_64 -OutFile .tools\rustup-init.exe
    & .\.tools\rustup-init.exe -y --profile minimal --default-toolchain stable-x86_64-pc-windows-gnu --no-modify-path
    if ($LASTEXITCODE -ne 0) { throw 'Rust setup failed' }
}
if (!(Test-Path '.tools\w64devkit\bin\as.exe')) {
    Invoke-WebRequest https://github.com/skeeto/w64devkit/releases/download/v2.12.0/w64devkit-x64-2.12.0.7z.exe -OutFile .tools\w64devkit.exe
    if ((Get-FileHash .tools\w64devkit.exe).Hash -ne '1D4842404CC394B15E49978707E8995C8BA29DA366BCD2C34561381DDD556D5E') { throw 'MinGW checksum mismatch' }
    & .\.tools\w64devkit.exe -y "-o$toolsRoot"
    if ($LASTEXITCODE -ne 0) { throw 'MinGW extraction failed' }
}
if (!(Test-Path '.tools\ffmpeg-stable\ffmpeg-8.0.1-essentials_build\bin\ffmpeg.exe')) {
    Invoke-WebRequest https://github.com/GyanD/codexffmpeg/releases/download/8.0.1/ffmpeg-8.0.1-essentials_build.zip -OutFile .tools\ffmpeg-stable.zip
    if ((Get-FileHash .tools\ffmpeg-stable.zip).Hash -ne 'E2AAEAA0FDBC397D4794828086424D4AAA2102CEF1FB6874F6FFD29C0B88B673') { throw 'FFmpeg checksum mismatch' }
    Expand-Archive .tools\ffmpeg-stable.zip .tools\ffmpeg-stable -Force
}
Write-Host 'Build tools ready. Install .NET 10 SDK for the Windows desktop shell, then run build-desktop.ps1.'
