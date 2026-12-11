$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (!$env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (!$env:JAVA_HOME) { $env:JAVA_HOME = (Get-Item (Get-Command java).Source).Directory.Parent.FullName }
if (!(Test-Path '.tools\gradle-8.13\bin\gradle.bat')) {
    Invoke-WebRequest https://services.gradle.org/distributions/gradle-8.13-bin.zip -OutFile .tools\gradle.zip
    Expand-Archive .tools\gradle.zip .tools -Force
}
('sdk.dir=' + $env:ANDROID_HOME.Replace('\','/')) | Set-Content android\local.properties
$sdkManager = Join-Path $env:ANDROID_HOME 'cmdline-tools\latest\bin\sdkmanager.bat'
if (!(Test-Path (Join-Path $env:ANDROID_HOME 'platforms\android-36\android.jar'))) {
    & $sdkManager 'platforms;android-36' 'build-tools;36.0.0'
    if ($LASTEXITCODE -ne 0) { throw 'Android SDK setup failed' }
}
$signingRoot = Join-Path $PSScriptRoot '.tools\android-signing'
New-Item -ItemType Directory -Force $signingRoot,dist | Out-Null
$passwordFile = Join-Path $signingRoot 'key.pass'
$keystore = Join-Path $signingRoot 'supercon-release.jks'
if (!(Test-Path $keystore)) {
    $secretBytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($secretBytes)
    [Convert]::ToBase64String($secretBytes) | Set-Content $passwordFile -NoNewline
    & (Join-Path $env:JAVA_HOME 'bin\keytool.exe') -genkeypair -keystore $keystore -storepass:file $passwordFile -keypass:file $passwordFile -alias supercon -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=SuperCon Local Build, O=SuperCon, C=VN'
    if ($LASTEXITCODE -ne 0) { throw 'APK signing key generation failed' }
}
& .\.tools\gradle-8.13\bin\gradle.bat -p android :app:assembleRelease --console=plain
if ($LASTEXITCODE -ne 0) { throw 'Android build failed' }
$buildTools = Join-Path $env:ANDROID_HOME 'build-tools\36.0.0'
& (Join-Path $buildTools 'zipalign.exe') -f -P 16 4 android\app\build\outputs\apk\release\app-release-unsigned.apk .tools\android-aligned.apk
if ($LASTEXITCODE -ne 0) { throw 'APK alignment failed' }
& (Join-Path $buildTools 'apksigner.bat') sign --ks $keystore --ks-key-alias supercon --ks-pass "file:$passwordFile" --out dist\SuperCon-Android.apk .tools\android-aligned.apk
if ($LASTEXITCODE -ne 0) { throw 'APK signing failed' }
& (Join-Path $buildTools 'apksigner.bat') verify --verbose dist\SuperCon-Android.apk
if ($LASTEXITCODE -ne 0) { throw 'APK signature verification failed' }
Write-Host 'Android ready: dist\SuperCon-Android.apk'
