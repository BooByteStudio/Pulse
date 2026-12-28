# BooByte Pulse - Release Kit Builder (Portable ZIP + Optional Inno Setup Windows Installer + SHA256SUMS)
param(
  [switch]$SkipInstaller
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$PkgJson = Get-Content -Path (Join-Path $RepoRoot 'package.json') -Raw | ConvertFrom-Json
$Version = [string]$PkgJson.version

$ReleaseDir = Join-Path $RepoRoot 'release'
$StageDir = Join-Path $ReleaseDir "staging\boobyte-pulse-$Version"
if (Test-Path $ReleaseDir) {
  Remove-Item -Path $ReleaseDir -Recurse -Force
}
New-Item -ItemType Directory -Path $StageDir -Force | Out-Null

# Copy distribution payload
$dirsToCopy = @('bin', 'src', 'ui')
foreach ($d in $dirsToCopy) {
  Copy-Item -Path (Join-Path $RepoRoot $d) -Destination (Join-Path $StageDir $d) -Recurse -Force
}

New-Item -ItemType Directory -Path (Join-Path $StageDir 'scripts') -Force | Out-Null
Copy-Item -Path (Join-Path $RepoRoot 'scripts\pulse-notify.ps1') -Destination (Join-Path $StageDir 'scripts\pulse-notify.ps1') -Force

$rootFiles = @('package.json', 'LICENSE', 'TRADEMARK.md', 'SECURITY.md', 'README.md')
foreach ($f in $rootFiles) {
  Copy-Item -Path (Join-Path $RepoRoot $f) -Destination (Join-Path $StageDir $f) -Force
}

# Create crisp double-click Windows launchers
$launchLive = @"
@echo off
setlocal
set "APP_DIR=%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo BooByte Pulse requires Node.js 20.11 or newer.
  echo Download Node.js LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
node "%APP_DIR%bin\boobyte-pulse.mjs" %*
"@

$launchDemo = @"
@echo off
setlocal
call "%~dp0BooByte-Pulse.cmd" --demo %*
"@

Set-Content -Path (Join-Path $StageDir 'BooByte-Pulse.cmd') -Value $launchLive -Encoding Ascii
Set-Content -Path (Join-Path $StageDir 'BooByte-Pulse-Demo.cmd') -Value $launchDemo -Encoding Ascii

# 1. Build Portable ZIP
$ZipPath = Join-Path $ReleaseDir "boobyte-pulse-$Version-portable.zip"
Compress-Archive -Path (Join-Path $StageDir '*') -DestinationPath $ZipPath -Force
Write-Output "Built portable archive: $ZipPath"

# 2. Build Windows Installer via Inno Setup 6 (if available)
$IsccCandidates = @(
  "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
  "C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
  "C:\Program Files\Inno Setup 6\ISCC.exe"
)
$IsccPath = $null
foreach ($cand in $IsccCandidates) {
  if (Test-Path $cand) {
    $IsccPath = $cand
    break
  }
}

$InstallerPath = Join-Path $ReleaseDir "BooBytePulse-Setup-$Version.exe"
if (-not $SkipInstaller -and $IsccPath) {
  $IssPath = Join-Path $ReleaseDir 'staging\boobyte-pulse.iss'
  $IssContent = @"
[Setup]
AppId={{8E9D5C62-6E39-44C4-B4A2-7D31259B92A1}
AppName=BooByte Pulse
AppVersion=$Version
AppPublisher=BOOBYTE LLC
AppPublisherURL=https://boobyte.com/pulse
DefaultDirName={localappdata}\Programs\BooBytePulse
DefaultGroupName=BooByte Pulse
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
OutputDir=$ReleaseDir
OutputBaseFilename=BooBytePulse-Setup-$Version
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
LicenseFile=$StageDir\LICENSE

[Tasks]
Name: "desktopicon"; Description: "Create a Desktop shortcut"; GroupDescription: "Additional shortcuts:"

[Files]
Source: "$StageDir\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\BooByte Pulse"; Filename: "{app}\BooByte-Pulse.cmd"; WorkingDir: "{app}"
Name: "{group}\BooByte Pulse (Demo Mode)"; Filename: "{app}\BooByte-Pulse-Demo.cmd"; WorkingDir: "{app}"
Name: "{group}\Uninstall BooByte Pulse"; Filename: "{uninstallexe}"
Name: "{autodesktop}\BooByte Pulse"; Filename: "{app}\BooByte-Pulse.cmd"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\BooByte-Pulse.cmd"; Description: "Launch BooByte Pulse now"; Flags: nowait postinstall skipifsilent shellexec
"@
  Set-Content -Path $IssPath -Value $IssContent -Encoding Ascii
  & $IsccPath '/Q' $IssPath
  if ($LASTEXITCODE -ne 0) {
    Write-Error "ISCC failed with exit code $LASTEXITCODE"
    exit $LASTEXITCODE
  }
  Write-Output "Built Windows installer: $InstallerPath"
} else {
  Write-Output "Skipped Inno Setup installer (SkipInstaller=$SkipInstaller, ISCC found=$([bool]$IsccPath))."
}

# Remove staging folder so release/ contains clean final artifacts only
Remove-Item -Path (Join-Path $ReleaseDir 'staging') -Recurse -Force

# 3. Generate SHA256SUMS.txt
$Artifacts = Get-ChildItem -Path $ReleaseDir -File | Where-Object { $_.Name -ne 'SHA256SUMS.txt' } | Sort-Object Name
$SumLines = @()
foreach ($art in $Artifacts) {
  $hash = (Get-FileHash -Path $art.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  $SumLines += "$hash  $($art.Name)"
}
$SumsPath = Join-Path $ReleaseDir 'SHA256SUMS.txt'
Set-Content -Path $SumsPath -Value ($SumLines -join "`r`n") -Encoding Ascii
Write-Output "Wrote checksums: $SumsPath"
Get-Content -Path $SumsPath
