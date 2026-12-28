# BooByte Pulse - Silent Windows Background Watcher & Toast Notifier (PowerShell 5.1)
param(
  [int]$Port = 8791,
  [string]$DataDir = ''
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$CliScript = Join-Path $RepoRoot 'bin\boobyte-pulse.mjs'

$nodeExe = $null
if ($env:BOOBYTE_PULSE_NODE_EXE -and (Test-Path $env:BOOBYTE_PULSE_NODE_EXE)) {
  $nodeExe = $env:BOOBYTE_PULSE_NODE_EXE
}
if (-not $nodeExe) {
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if ($nodeCmd) { $nodeExe = $nodeCmd.Source }
}
if (-not $nodeExe) {
  foreach ($cand in @(
    "$env:ProgramFiles\nodejs\node.exe",
    "$env:LOCALAPPDATA\Programs\nodejs\node.exe",
    "${env:ProgramFiles(x86)}\nodejs\node.exe",
    "$env:USERPROFILE\.volta\bin\node.exe"
  )) {
    if ($cand -and (Test-Path $cand)) { $nodeExe = $cand; break }
  }
}

if (-not $nodeExe) {
  Write-Error 'Node.js 20.11+ is required to run BooByte Pulse.'
  exit 1
}

$cliArgs = @($CliScript, '--check-only')
if ($DataDir) {
  $cliArgs += @('--data-dir', $DataDir)
}

$rawJson = & $nodeExe @cliArgs 2>$null
if (-not $rawJson) { exit 0 }

$data = $null
try {
  $data = $rawJson | ConvertFrom-Json
} catch {
  exit 0
}

if (-not $data -or -not $data.ok -or -not $data.hasNewActivity) {
  exit 0
}

$parts = @()
if ($null -ne $data.deltas.comments -and [int]$data.deltas.comments -gt 0) {
  $parts += "+$($data.deltas.comments) new comment(s)"
}
if ($null -ne $data.deltas.githubHumanInstalls -and [int]$data.deltas.githubHumanInstalls -gt 0) {
  $parts += "+$($data.deltas.githubHumanInstalls) human install(s)"
}
if ($null -ne $data.deltas.githubStars -and [int]$data.deltas.githubStars -gt 0) {
  $parts += "+$($data.deltas.githubStars) GitHub star(s)"
}
if ($null -ne $data.deltas.views -and [int]$data.deltas.views -gt 0) {
  $parts += "+$($data.deltas.views) views"
}
if ($null -ne $data.deltas.revenueOrders -and [int]$data.deltas.revenueOrders -gt 0) {
  $parts += "+$($data.deltas.revenueOrders) order(s)"
}

if ($parts.Count -eq 0) { exit 0 }

$summary = $parts -join ', '
$title = 'BooByte Pulse: New Activity'

try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $notify = New-Object System.Windows.Forms.NotifyIcon
  $notify.Icon = [System.Drawing.SystemIcons]::Information
  $notify.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Info
  $notify.BalloonTipTitle = $title
  $notify.BalloonTipText = "$summary. Open http://127.0.0.1:$Port/ to inspect."
  $notify.Visible = $true
  $notify.ShowBalloonTip(7000)
  Start-Sleep -Seconds 8
  $notify.Dispose()
} catch {
  Write-Output "$title - $summary"
}
