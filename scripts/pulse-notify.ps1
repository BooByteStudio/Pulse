# BooByte Pulse - Silent Windows Background Watcher & Clickable Toast Notifier (PowerShell 5.1)
param(
  [ValidateRange(1, 65535)]
  [int]$Port = 8791,
  [string]$DataDir = '',
  [switch]$TestToast
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$CliScript = Join-Path $RepoRoot 'bin\boobyte-pulse.mjs'
$TargetUrl = "http://127.0.0.1:$Port/"
$AppId = 'BooByte.Pulse'

function Find-NodeExe {
  if ($env:BOOBYTE_PULSE_NODE_EXE -and (Test-Path $env:BOOBYTE_PULSE_NODE_EXE)) {
    return $env:BOOBYTE_PULSE_NODE_EXE
  }
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if ($nodeCmd) { return $nodeCmd.Source }
  foreach ($cand in @(
    "$env:ProgramFiles\nodejs\node.exe",
    "$env:LOCALAPPDATA\Programs\nodejs\node.exe",
    "${env:ProgramFiles(x86)}\nodejs\node.exe",
    "$env:USERPROFILE\.volta\bin\node.exe",
    "$env:APPDATA\nvm\current\node.exe"
  )) {
    if ($cand -and (Test-Path $cand)) { return $cand }
  }
  return $null
}

function Test-LoopbackPortListening {
  param([int]$CheckPort)
  $tcp = $null
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $iar = $tcp.BeginConnect('127.0.0.1', $CheckPort, $null, $null)
    if ($iar.AsyncWaitHandle.WaitOne(250, $false)) {
      $tcp.EndConnect($iar)
      return $true
    }
    return $false
  } catch {
    return $false
  } finally {
    if ($tcp) { $tcp.Dispose() }
  }
}

function Ensure-PulseServerRunning {
  param([int]$ListenPort, [string]$NodePath, [string]$DataDirectory)
  if (Test-LoopbackPortListening -CheckPort $ListenPort) { return }
  $vbsPath = Join-Path $RepoRoot 'BooByte-Pulse-Silent.vbs'
  $extra = @('--no-open', '--port', "$ListenPort")
  if ($DataDirectory) {
    $extra += @('--data-dir', $DataDirectory)
  }
  try {
    if (Test-Path $vbsPath) {
      $argList = @("""$vbsPath""") + ($extra | ForEach-Object { if ($_ -match '\s') { """$_""" } else { $_ } })
      Start-Process -FilePath 'wscript.exe' -ArgumentList ($argList -join ' ') -WindowStyle Hidden | Out-Null
    } elseif ($NodePath -and (Test-Path $CliScript)) {
      $argList = @("""$CliScript""") + ($extra | ForEach-Object { if ($_ -match '\s') { """$_""" } else { $_ } })
      Start-Process -FilePath $NodePath -ArgumentList ($argList -join ' ') -WindowStyle Hidden | Out-Null
    }
  } catch {
    # Non-fatal: still display the notification even if autostart cannot run.
  }
}

function Ensure-PulseAppUserModelId {
  param([string]$IconPngPath)
  $regPath = "HKCU:\Software\Classes\AppUserModelId\$AppId"
  if (-not (Test-Path $regPath)) {
    New-Item -Path $regPath -Force | Out-Null
  }
  New-ItemProperty -Path $regPath -Name 'DisplayName' -Value 'BooByte Pulse' -PropertyType String -Force | Out-Null
  New-ItemProperty -Path $regPath -Name 'IconBackgroundColor' -Value 'FF000000' -PropertyType String -Force | Out-Null
  if ($IconPngPath -and (Test-Path $IconPngPath)) {
    New-ItemProperty -Path $regPath -Name 'IconUri' -Value $IconPngPath -PropertyType String -Force | Out-Null
  }
}

function Show-PulseWinRtToast {
  param(
    [string]$TitleText,
    [string]$BodyText,
    [string]$UrlToOpen,
    [string]$IconPngPath
  )
  Ensure-PulseAppUserModelId -IconPngPath $IconPngPath

  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
  [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null

  $escTitle = [System.Security.SecurityElement]::Escape($TitleText)
  $escBody = [System.Security.SecurityElement]::Escape($BodyText)
  $escUrl = [System.Security.SecurityElement]::Escape($UrlToOpen)
  $imgTag = ''
  if ($IconPngPath -and (Test-Path $IconPngPath)) {
    $iconUri = ([System.Uri]$IconPngPath).AbsoluteUri
    $escIconUri = [System.Security.SecurityElement]::Escape($iconUri)
    $imgTag = "<image placement=`"appLogoOverride`" src=`"$escIconUri`" />"
  }

  $toastXml = @"
<toast launch="$escUrl" activationType="protocol">
  <visual>
    <binding template="ToastGeneric">
      <text>$escTitle</text>
      <text>$escBody</text>
      $imgTag
    </binding>
  </visual>
  <actions>
    <action content="Open BooByte Pulse" arguments="$escUrl" activationType="protocol" />
  </actions>
</toast>
"@

  $xmlDoc = New-Object Windows.Data.Xml.Dom.XmlDocument
  $xmlDoc.LoadXml($toastXml)
  $toast = New-Object Windows.UI.Notifications.ToastNotification $xmlDoc
  $toast.Tag = 'pulse-activity'
  $toast.Group = 'boobyte-pulse'
  $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($AppId)
  $notifier.Show($toast)
}

function Show-PulseBalloonFallback {
  param(
    [string]$TitleText,
    [string]$BodyText,
    [string]$UrlToOpen,
    [string]$IconIcoPath
  )
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $notify = New-Object System.Windows.Forms.NotifyIcon
  $customIcon = $null
  $script:clicked = $false
  try {
    if ($IconIcoPath -and (Test-Path $IconIcoPath)) {
      $customIcon = New-Object System.Drawing.Icon($IconIcoPath)
      $notify.Icon = $customIcon
    } else {
      $notify.Icon = [System.Drawing.SystemIcons]::Information
    }
    $notify.Text = 'BooByte Pulse'
    $notify.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Info
    $notify.BalloonTipTitle = $TitleText
    $notify.BalloonTipText = $BodyText
    $openAction = {
      $script:clicked = $true
      Start-Process $UrlToOpen | Out-Null
    }
    $notify.add_BalloonTipClicked($openAction)
    $notify.add_Click($openAction)
    $notify.Visible = $true
    $notify.ShowBalloonTip(9000)
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    while (-not $script:clicked -and [DateTime]::UtcNow -lt $deadline) {
      [System.Windows.Forms.Application]::DoEvents()
      Start-Sleep -Milliseconds 50
    }
  } finally {
    $notify.Visible = $false
    $notify.Dispose()
    if ($customIcon) { $customIcon.Dispose() }
  }
}

$nodeExe = Find-NodeExe
$iconPng = Join-Path $RepoRoot 'ui\boobyte-pulse.png'
$iconIco = Join-Path $RepoRoot 'ui\boobyte-pulse.ico'

if ($TestToast) {
  $title = 'BooByte Pulse: Click-to-Open Ready'
  $summary = 'Click this notification or Open BooByte Pulse to launch your local dashboard.'
  Ensure-PulseServerRunning -ListenPort $Port -NodePath $nodeExe -DataDirectory $DataDir
} else {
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
  $assetHitsDelta = 0
  if ($null -ne $data.deltas.githubHumanInstalls -and [int]$data.deltas.githubHumanInstalls -gt 0) {
    $assetHitsDelta = [int]$data.deltas.githubHumanInstalls
  } elseif ($null -ne $data.deltas.githubDownloads -and [int]$data.deltas.githubDownloads -gt 0) {
    $assetHitsDelta = [int]$data.deltas.githubDownloads
  }
  if ($assetHitsDelta -gt 0) {
    $parts += "+$assetHitsDelta GitHub asset hit(s)"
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

  $summary = ($parts -join ', ') + ' (Click to open BooByte Pulse)'
  $title = 'BooByte Pulse: New Activity'
  Ensure-PulseServerRunning -ListenPort $Port -NodePath $nodeExe -DataDirectory $DataDir
}

try {
  Show-PulseWinRtToast -TitleText $title -BodyText $summary -UrlToOpen $TargetUrl -IconPngPath $iconPng
} catch {
  try {
    Show-PulseBalloonFallback -TitleText $title -BodyText $summary -UrlToOpen $TargetUrl -IconIcoPath $iconIco
  } catch {
    Write-Output "$title - $summary ($TargetUrl)"
  }
}
