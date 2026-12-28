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

# Create resilient CLI launcher (.cmd) that checks BOOBYTE_PULSE_NODE_EXE, PATH, and standard Windows locations
$launchLive = @"
@echo off
setlocal
set "APP_DIR=%~dp0"
set "NODE_EXE="
if defined BOOBYTE_PULSE_NODE_EXE if exist "%BOOBYTE_PULSE_NODE_EXE%" set "NODE_EXE=%BOOBYTE_PULSE_NODE_EXE%"
if not defined NODE_EXE (
  for /f "delims=" %%I in ('where node 2^>nul') do (
    set "NODE_EXE=%%I"
    goto :run_node
  )
)
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE if exist "%USERPROFILE%\.volta\bin\node.exe" set "NODE_EXE=%USERPROFILE%\.volta\bin\node.exe"
if not defined NODE_EXE if exist "%APPDATA%\nvm\current\node.exe" set "NODE_EXE=%APPDATA%\nvm\current\node.exe"
:run_node
if not defined NODE_EXE (
  echo BooByte Pulse requires Node.js 20.11 or newer.
  echo Download Node.js LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
"%NODE_EXE%" "%APP_DIR%bin\boobyte-pulse.mjs" %*
"@

$launchDemo = @"
@echo off
setlocal
call "%~dp0BooByte-Pulse.cmd" --demo %*
"@

# Create zero-console-window VBS launcher with direct Node.js discovery and friendly missing-Node dialog
$launchSilent = @"
Option Explicit
Dim sh, fso, appDir, nodeExe, cand, extraArgs, i, resp, pathParts, pDir
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
nodeExe = ""

Dim customNode
customNode = sh.ExpandEnvironmentStrings("%BOOBYTE_PULSE_NODE_EXE%")
If customNode <> "" And customNode <> "%BOOBYTE_PULSE_NODE_EXE%" Then
  If fso.FileExists(customNode) Then nodeExe = customNode
End If

If nodeExe = "" Then
  pathParts = Split(sh.ExpandEnvironmentStrings("%PATH%"), ";")
  For Each pDir In pathParts
    pDir = Trim(Replace(pDir, """", ""))
    If pDir <> "" Then
      If Right(pDir, 1) = "\" Then pDir = Left(pDir, Len(pDir) - 1)
      If fso.FileExists(pDir & "\node.exe") Then
        nodeExe = pDir & "\node.exe"
        Exit For
      End If
    End If
  Next
End If

If nodeExe = "" Then
  Dim candidates
  candidates = Array( _
    sh.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe"), _
    sh.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\nodejs\node.exe"), _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%\nodejs\node.exe"), _
    sh.ExpandEnvironmentStrings("%USERPROFILE%\.volta\bin\node.exe"), _
    sh.ExpandEnvironmentStrings("%APPDATA%\nvm\current\node.exe") _
  )
  For Each cand In candidates
    If fso.FileExists(cand) Then
      nodeExe = cand
      Exit For
    End If
  Next
End If

If nodeExe = "" Then
  resp = MsgBox("BooByte Pulse requires Node.js 20.11 or newer." & vbCrLf & vbCrLf & "Open https://nodejs.org/ to download Node.js LTS now?", vbYesNo + vbExclamation, "BooByte Pulse")
  If resp = vbYes Then
    sh.Run "https://nodejs.org/", 1, False
  End If
  WScript.Quit 1
End If

extraArgs = ""
If WScript.Arguments.Count > 0 Then
  For i = 0 To WScript.Arguments.Count - 1
    extraArgs = extraArgs & " " & WScript.Arguments(i)
  Next
End If

sh.Run """" & nodeExe & """ """ & appDir & "\bin\boobyte-pulse.mjs""" & extraArgs, 0, False
"@

Set-Content -Path (Join-Path $StageDir 'BooByte-Pulse.cmd') -Value $launchLive -Encoding Ascii
Set-Content -Path (Join-Path $StageDir 'BooByte-Pulse-Demo.cmd') -Value $launchDemo -Encoding Ascii
Set-Content -Path (Join-Path $StageDir 'BooByte-Pulse-Silent.vbs') -Value $launchSilent -Encoding Ascii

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

$IconPath = Join-Path $StageDir 'ui\boobyte-pulse.ico'
$SetupIconLine = ''
if (Test-Path $IconPath) {
  $SetupIconLine = "SetupIconFile=$IconPath"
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
$SetupIconLine

[Tasks]
Name: "desktopicon"; Description: "Create a Desktop shortcut"; GroupDescription: "Additional shortcuts:"

[Files]
Source: "$StageDir\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\BooByte Pulse"; Filename: "wscript.exe"; Parameters: """{app}\BooByte-Pulse-Silent.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\ui\boobyte-pulse.ico"
Name: "{group}\BooByte Pulse (Demo Mode)"; Filename: "wscript.exe"; Parameters: """{app}\BooByte-Pulse-Silent.vbs"" --demo"; WorkingDir: "{app}"; IconFilename: "{app}\ui\boobyte-pulse.ico"
Name: "{group}\Uninstall BooByte Pulse"; Filename: "{uninstallexe}"
Name: "{autodesktop}\BooByte Pulse"; Filename: "wscript.exe"; Parameters: """{app}\BooByte-Pulse-Silent.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\ui\boobyte-pulse.ico"; Tasks: desktopicon

[Run]
Filename: "wscript.exe"; Parameters: """{app}\BooByte-Pulse-Silent.vbs"""; Description: "Launch BooByte Pulse now"; Flags: nowait postinstall skipifsilent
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
