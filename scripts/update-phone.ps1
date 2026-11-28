# Run in ordinary Windows PowerShell when the agent cannot access the host SDK/USB.
# Builds the committed checkout in a new short path; never uninstalls or clears apps.
[CmdletBinding()]
param(
    [string]$SdkPath,
    [string]$Serial,
    [string]$BuildRoot = 'C:\workspace',
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
$sourceRoot = Split-Path -Parent $PSScriptRoot

function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Program failed (exit $LASTEXITCODE). No uninstall or data reset will be attempted."
    }
}

function Get-Sdk {
    $candidates = @($SdkPath, $env:ANDROID_HOME, $env:ANDROID_SDK_ROOT,
        (Join-Path $env:LOCALAPPDATA 'Android\Sdk'))
    # Store-packaged Claude redirects LOCALAPPDATA into its private LocalCache.
    # Its local.properties can still name the unredirected path, which is absent
    # when this updater runs in ordinary PowerShell.
    $packages = Join-Path $env:USERPROFILE 'AppData\Local\Packages'
    $claudePackages = @(Get-ChildItem -LiteralPath $packages -Directory -Filter 'Claude_*' -ErrorAction SilentlyContinue)
    foreach ($package in $claudePackages) {
        $candidates += Join-Path $package.FullName 'LocalCache\Local\Android\Sdk'
    }
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath (Join-Path $candidate 'platform-tools\adb.exe'))) {
            return (Resolve-Path -LiteralPath $candidate).Path
        }
    }
    throw "Android SDK not found. Checked: $($candidates -join '; '). Supply -SdkPath if it is installed elsewhere."
}

try {
    $sdk = Get-Sdk
    $adb = Join-Path $sdk 'platform-tools\adb.exe'
    $git = (Get-Command git.exe -ErrorAction Stop).Source
    $npm = (Get-Command npm.cmd -ErrorAction Stop).Source
    $node = (Get-Command node.exe -ErrorAction Stop).Source
    Invoke-Checked $adb @('start-server')
    $devices = @(& $adb devices)
    if ($LASTEXITCODE -ne 0) { throw 'ADB could not list devices.' }
    $phones = @($devices | ForEach-Object {
        if ($_ -match '^(\S+)\s+device\s*$' -and $Matches[1] -notlike 'emulator-*') { $Matches[1] }
    })
    if (!$Serial) {
        if ($phones.Count -ne 1) {
            throw "Expected one authorized phone; found $($phones.Count). Unlock it and accept USB debugging, or supply -Serial. ADB: $($devices -join '; ')"
        }
        $Serial = $phones[0]
    }
    if ($Serial -notin $phones) { throw "Phone $Serial is not authorized/connected: $($devices -join '; ')" }
    $abi = (& $adb -s $Serial shell getprop ro.product.cpu.abi | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $abi -ne 'arm64-v8a') { throw "This updater builds arm64-v8a; detected '$abi'." }
    $revision = (& $git -C $sourceRoot rev-parse HEAD | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Cannot identify the source commit.' }
    $dirty = & $git -C $sourceRoot status --porcelain
    if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Commit or resolve local changes first: the updater builds the exact committed revision.' }
    Write-Host "Phone: $Serial ($abi). Source: $revision. SDK: $sdk"
    if ($CheckOnly) { Write-Host 'Connection and source checks passed; nothing built or installed.'; exit 0 }

    # Avoid serving another project's/stale bundle to Quire Dev. Do not kill other processes.
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 8081)
    try { $listener.Start() } catch { throw 'Port 8081 is occupied. Close the existing Metro server and rerun this updater.' }
    finally { $listener.Stop() }

    $env:ANDROID_HOME = $sdk
    $env:ANDROID_SDK_ROOT = $sdk
    $env:CI = '1'
    $env:EXPO_NO_TELEMETRY = '1'
    if (!$env:JAVA_HOME -or !(Test-Path -LiteralPath (Join-Path $env:JAVA_HOME 'bin\javac.exe'))) {
        $jdk = Get-ChildItem -LiteralPath 'C:\Program Files\Microsoft' -Directory -Filter 'jdk-17*' |
            Sort-Object Name -Descending | Select-Object -First 1
        if (!$jdk) { throw 'JDK 17 is required. Set JAVA_HOME to its installation directory.' }
        $env:JAVA_HOME = $jdk.FullName
    }
    $env:PATH = "$(Join-Path $env:JAVA_HOME 'bin');$env:PATH"
    $work = Join-Path $BuildRoot ("quire-phone-" + $revision.Substring(0, 8) + '-' + [guid]::NewGuid().ToString('N').Substring(0, 6))
    New-Item -ItemType Directory -Path $BuildRoot -Force | Out-Null
    Invoke-Checked $git @('clone', '--no-hardlinks', '--no-checkout', $sourceRoot, $work)
    Invoke-Checked $git @('-C', $work, 'checkout', '--detach', $revision)
    Push-Location -LiteralPath $work
    $transcribing = $false
    try {
        Start-Transcript -LiteralPath (Join-Path $work 'update-phone.log') -Force | Out-Null
        $transcribing = $true
        Write-Host "Building in $work. Native compilation can take several minutes."
        Invoke-Checked $npm @('ci')
        Invoke-Checked $npm @('test')
        Invoke-Checked $node @('node_modules\typescript\bin\tsc', '--noEmit')
        Invoke-Checked $npm @('run', 'reader')
        Invoke-Checked $node @('node_modules\expo\bin\cli', 'prebuild', '--platform', 'android', '--no-install')

        $properties = 'sdk.dir=' + $sdk.Replace('\', '/') + "`n"
        # Match the Windows toolchain Claude used; the checked-in plugin handles CMake 4 policies.
        $cmake = Join-Path $sdk 'cmake\4.1.2'
        if (Test-Path -LiteralPath (Join-Path $cmake 'bin\cmake.exe')) {
            $properties += 'cmake.dir=' + $cmake.Replace('\', '/') + "`n"
        }
        [System.IO.File]::WriteAllText((Join-Path $work 'android\local.properties'), $properties)
        # Keep the existing local build's signing identity if present; never print key contents.
        $oldKey = 'C:\dev\quire\android\app\debug.keystore'
        if (Test-Path -LiteralPath $oldKey) {
            Copy-Item -LiteralPath $oldKey -Destination 'android\app\debug.keystore' -Force
        }
        Invoke-Checked (Join-Path $work 'android\gradlew.bat') @('-p', 'android', 'assembleDebug', 'assembleRelease', '-PreactNativeArchitectures=arm64-v8a')
        $release = Join-Path $work 'android\app\build\outputs\apk\release\app-release.apk'
        $debug = Join-Path $work 'android\app\build\outputs\apk\debug\app-debug.apk'
        foreach ($apk in @($release, $debug)) {
            if (!(Test-Path -LiteralPath $apk) -or (Get-Item -LiteralPath $apk).Length -eq 0) {
                throw "Build output missing: $apk. Nothing will be installed."
            }
        }

        Write-Host 'Installing Quire. Keep the phone unlocked and accept any Install via USB prompt.'
        Invoke-Checked $adb @('-s', $Serial, 'install', '-r', $release)
        Write-Host 'Quire updated. Installing Quire Dev (its library is separate).'
        Invoke-Checked $adb @('-s', $Serial, 'install', '-r', $debug)
        foreach ($package in @('app.quire.reader', 'app.quire.reader.dev')) {
            $installed = & $adb -s $Serial shell pm path $package
            if ($LASTEXITCODE -ne 0 -or !($installed -match '^package:')) { throw "Installation could not be verified for $package." }
            Write-Host "Verified installed package: $package"
        }

        $metro = Start-Process -FilePath $node -ArgumentList @('node_modules\expo\bin\cli', 'start', '--host', 'localhost', '--port', '8081') -WorkingDirectory $work -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $work 'metro.log') -RedirectStandardError (Join-Path $work 'metro-errors.log')
        $ready = $false
        for ($i = 0; $i -lt 45; $i++) {
            if ($metro.HasExited) { break }
            try {
                $response = Invoke-WebRequest -Uri 'http://127.0.0.1:8081/status' -UseBasicParsing -TimeoutSec 1
                if ($response.Content -match 'packager-status:running') { $ready = $true; break }
            } catch { }
            Start-Sleep -Seconds 1
        }
        if ($ready) {
            Invoke-Checked $adb @('-s', $Serial, 'reverse', 'tcp:8081', 'tcp:8081')
            Write-Host "Quire Dev Metro is running (PID $($metro.Id)); logs: $work\metro.log"
        } else {
            Write-Warning "Both apps installed, but Metro did not become ready. Quire works standalone; inspect $work\metro-errors.log before opening Quire Dev."
        }
        Invoke-Checked $adb @('-s', $Serial, 'shell', 'am', 'start', '-W', '-n', 'app.quire.reader/.MainActivity')
        Write-Host "UPDATE COMPLETE: both apps installed from $revision. Libraries were not cleared."
        Write-Host "Builds and logs: $work"
    } finally {
        if ($transcribing) { Stop-Transcript | Out-Null }
        Write-Host "Build/install log: $work\update-phone.log"
        Pop-Location
    }
} catch {
    Write-Error $_ -ErrorAction Continue
    exit 1
}
