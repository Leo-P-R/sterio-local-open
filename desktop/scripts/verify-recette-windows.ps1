# Vérifie l'essai Windows avant de le conserver.
#
# Le lanceur est lu d'abord. S'il n'oriente pas les données et les
# sauvegardes vers Sterio-test, ou s'il ouvre Sterio.exe avant ces
# affectations, on s'arrête sans démarrer l'application.
# Ensuite seulement, cmd.exe lance Tester-Sterio.cmd. On n'appelle
# jamais Sterio.exe directement.
#
# Un cabinet vide ne reçoit pas d'archive au démarrage : la sauvegarde
# automatique s'abstient tant qu'il n'y a ni dispositif, ni stérilisateur,
# ni opérateur, ni cycle, ni dossier. Dès que le journal confirme
# l'écoute et le dossier d'essai, on demande une archive au serveur
# local. C'est l'application qui l'écrit, dans le dossier qu'elle a
# annoncé. Rien ne doit apparaître dans Documents\Sterio\Sauvegardes.

param(
  [Parameter(Mandatory = $true)]
  [string]$UnpackedDir
)

$ErrorActionPreference = 'Stop'
# Un code de sortie de cmd.exe ou de taskkill ne doit pas devenir une
# exception avant qu'on l'ait lu. Les erreurs des cmdlets, elles, stoppent.
$PSNativeCommandUseErrorActionPreference = $false

function Write-Step([string]$Message) {
  Write-Host "[sterio] $Message"
}

function Get-SetValue([string]$Line, [string]$Name) {
  $pattern = '^\s*set\s+"?' + [regex]::Escape($Name) + '=(.*)$'
  $match = [regex]::Match($Line, $pattern, [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
  if (-not $match.Success) {
    return $null
  }
  return $match.Groups[1].Value.Trim().Trim('"')
}

# Une ligne ouvre l'exécutable si elle le nomme, hors commentaire,
# hors echo et hors test d'existence.
function Test-LaunchLine([string]$Line) {
  $trim = $Line.Trim()
  if ($trim -match '^(?i)(rem\b|::)') {
    return $false
  }
  if ($trim -notmatch '(?i)Sterio\.exe') {
    return $false
  }
  if ($trim -match '(?i)^\s*echo\b') {
    return $false
  }
  if ($trim -match '(?i)^\s*if\s+(not\s+)?exist\b') {
    return $false
  }
  return $true
}

# Refuse un lanceur qui n'isole pas l'essai. Aucun processus n'est créé ici.
function Assert-Launcher([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) {
    throw "Lanceur introuvable : $Path"
  }
  $text = [System.IO.File]::ReadAllText($Path)
  if ($text -match 'STERIO_BACKUP_PROBE') {
    throw "Le lanceur ne doit pas poser STERIO_BACKUP_PROBE."
  }
  $lines = $text -split '\r?\n'
  $launchIndex = -1
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if (Test-LaunchLine $lines[$i]) {
      $launchIndex = $i
      break
    }
  }
  if ($launchIndex -lt 0) {
    throw "Le lanceur n'ouvre pas Sterio.exe."
  }

  $dataValue = $null
  $backupValue = $null
  for ($i = 0; $i -lt $launchIndex; $i++) {
    $data = Get-SetValue $lines[$i] 'STERIO_DATA_DIR'
    if ($null -ne $data) {
      $dataValue = $data
    }
    $backup = Get-SetValue $lines[$i] 'STERIO_BACKUP_DIR'
    if ($null -ne $backup) {
      $backupValue = $backup
    }
  }

  if ([string]::IsNullOrWhiteSpace($dataValue) -or ($dataValue -notlike '*Sterio-test*')) {
    throw "STERIO_DATA_DIR n'est pas affecté vers Sterio-test avant l'ouverture."
  }
  if ([string]::IsNullOrWhiteSpace($backupValue) -or ($backupValue -notlike '*Sterio-test*')) {
    throw "STERIO_BACKUP_DIR n'est pas affecté vers Sterio-test avant l'ouverture."
  }
  Write-Step "Lanceur accepté. Données : $dataValue. Sauvegardes : $backupValue."
}

function Clear-TrialEnvironment {
  foreach ($name in @('STERIO_DATA_DIR', 'STERIO_BACKUP_DIR', 'STERIO_BACKUP_PROBE', 'STERIO_PRINT_PROBE')) {
    Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue
  }
}

# Photo du dossier réel : absence, ou liste des fichiers et dossiers.
function Get-BackupPhoto([string]$Root) {
  if (-not (Test-Path -LiteralPath $Root)) {
    return [pscustomobject]@{ Exists = $false; Entries = @() }
  }
  $entries = @(Get-ChildItem -LiteralPath $Root -Force -Recurse | ForEach-Object {
    $relative = $_.FullName.Substring($Root.Length).TrimStart('\', '/')
    if ($_.PSIsContainer) {
      "dir|$relative"
    } else {
      "file|$relative|$($_.Length)|$($_.LastWriteTimeUtc.Ticks)"
    }
  } | Sort-Object)
  return [pscustomobject]@{ Exists = $true; Entries = $entries }
}

function Assert-SamePhoto($Before, $After, [string]$Root) {
  if (-not $Before.Exists -and -not $After.Exists) {
    Write-Step "Documents\Sterio\Sauvegardes est resté absent."
    return
  }
  if (-not $Before.Exists -and $After.Exists) {
    throw "Le dossier a été créé : $Root"
  }
  if ($Before.Exists -and -not $After.Exists) {
    throw "Le dossier a disparu : $Root"
  }
  $beforeSet = [System.Collections.Generic.HashSet[string]]::new([string[]]$Before.Entries)
  $afterSet = [System.Collections.Generic.HashSet[string]]::new([string[]]$After.Entries)
  $added = @($After.Entries | Where-Object { -not $beforeSet.Contains($_) })
  $removed = @($Before.Entries | Where-Object { -not $afterSet.Contains($_) })
  if ($added.Count -gt 0 -or $removed.Count -gt 0) {
    throw "Documents\Sterio\Sauvegardes a changé. Ajouts : $($added -join ' | '). Retraits : $($removed -join ' | ')."
  }
  Write-Step "Documents\Sterio\Sauvegardes n'a pas changé."
}

function Read-SharedText([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) {
    return $null
  }
  $stream = $null
  $reader = $null
  try {
    $stream = [System.IO.File]::Open(
      $Path,
      [System.IO.FileMode]::Open,
      [System.IO.FileAccess]::Read,
      [System.IO.FileShare]::ReadWrite
    )
    $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8, $true)
    return $reader.ReadToEnd()
  } finally {
    if ($null -ne $reader) {
      $reader.Dispose()
    } elseif ($null -ne $stream) {
      $stream.Dispose()
    }
  }
}

function Get-AnnouncedBackup([string]$LogText) {
  $found = [regex]::Matches($LogText, 'Dossier de sauvegarde : (.+)')
  if ($found.Count -lt 1) {
    return $null
  }
  return $found[$found.Count - 1].Groups[1].Value.Trim()
}

function Test-TrialBackupPath([string]$Announced) {
  $normalized = $Announced.Replace('/', '\').TrimEnd('\')
  return $normalized -match '(?i)\\Sterio-test\\sauvegardes$'
}

# Demande une archive au serveur déjà à l'écoute. Le dossier écrit est
# celui annoncé dans le journal, pas un chemin choisi ici.
function Request-TrialBackup([string]$LogText) {
  $found = [regex]::Match($LogText, 'Disponible sur (http://127\.0\.0\.1:\d+)')
  if (-not $found.Success) {
    throw "Le journal ne donne pas l'adresse locale."
  }
  $uri = $found.Groups[1].Value + '/api/desktop/backup/now'
  Write-Step "Demande d'une archive : $uri"
  # Corps JSON vide : la route n'en lit pas, et un type reconnu évite un refus.
  Invoke-WebRequest -Uri $uri -Method POST -ContentType 'application/json' -Body '{}' -UseBasicParsing -TimeoutSec 90 | Out-Null
}

function Stop-UnpackedSterio([string]$ExePath) {
  $exe = [System.IO.Path]::GetFullPath($ExePath)
  $procs = @(Get-CimInstance -ClassName Win32_Process -Filter "Name = 'Sterio.exe'" | Where-Object {
    $path = $_.ExecutablePath
    if (-not [string]::IsNullOrWhiteSpace($path)) {
      return ([System.IO.Path]::GetFullPath($path) -ieq $exe)
    }
    $command = [string]$_.CommandLine
    return $command.IndexOf($exe, [System.StringComparison]::OrdinalIgnoreCase) -ge 0
  })
  # Un seul arrêt de l’arbre : tuer chaque processus à part fait échouer
  # taskkill sur les enfants déjà fermés. 0, 1 et 128 couvrent « tué »
  # et « déjà parti ». Le code natif ne doit pas devenir celui du script.
  $roots = @($procs | Where-Object {
    $parentId = $_.ParentProcessId
    -not ($procs.ProcessId -contains $parentId)
  })
  if ($roots.Count -eq 0) {
    $roots = $procs
  }
  foreach ($proc in $roots) {
    & taskkill.exe /PID $proc.ProcessId /T /F *>$null
    if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne 1 -and $LASTEXITCODE -ne 128) {
      $code = $LASTEXITCODE
      $global:LASTEXITCODE = 0
      throw "taskkill a quitté avec le code $code pour le PID $($proc.ProcessId)."
    }
    Write-Step "Arrêt du PID $($proc.ProcessId)."
  }
  $global:LASTEXITCODE = 0
}

if (-not (Test-Path -LiteralPath $UnpackedDir)) {
  throw "Dossier d'essai introuvable : $UnpackedDir"
}
$UnpackedDir = (Resolve-Path -LiteralPath $UnpackedDir).Path
$launcher = Join-Path $UnpackedDir 'Tester-Sterio.cmd'
$exePath = Join-Path $UnpackedDir 'Sterio.exe'
$realBackup = Join-Path $env:USERPROFILE 'Documents\Sterio\Sauvegardes'
$trialLog = Join-Path $env:USERPROFILE 'Documents\Sterio-test\donnees\logs\sterio.log'
$trialBackup = Join-Path $env:USERPROFILE 'Documents\Sterio-test\sauvegardes'

# 1. Lire le lanceur. Un lanceur incorrect ne démarre pas l'application.
Assert-Launcher $launcher

$started = $false
$photo = $null
$logReady = $false
$backupLineOk = $false
$zipOk = $false
$backupAsked = $false
$announced = $null
$waitError = $null

try {
  # 2. L'environnement du job ne doit pas corriger un lanceur cassé.
  #    Les essais précédents sont déjà terminés.
  Clear-TrialEnvironment

  # 3. Photographier les sauvegardes réelles avant toute ouverture.
  $photo = Get-BackupPhoto $realBackup
  if ($photo.Exists) {
    Write-Step "Photo : $($photo.Entries.Count) entrée(s) dans $realBackup."
  } else {
    Write-Step "Photo : $realBackup est absent."
  }

  # 4. Démarrer uniquement par le lanceur.
  Write-Step "Ouverture par cmd.exe /c $launcher"
  Push-Location -LiteralPath $UnpackedDir
  try {
    & cmd.exe /c 'Tester-Sterio.cmd'
    $launcherCode = $LASTEXITCODE
  } finally {
    Pop-Location
  }
  $started = $true
  if ($launcherCode -ne 0) {
    throw "Le lanceur a quitté avec le code $launcherCode."
  }

  # 5. Attendre le journal, le dossier annoncé, puis l'archive d'essai.
  $deadline = (Get-Date).AddSeconds(180)
  while ((Get-Date) -lt $deadline) {
    try {
      $text = Read-SharedText $trialLog
    } catch {
      $text = $null
    }
    if ($text -and $text.Contains('Disponible sur http://127.0.0.1')) {
      $logReady = $true
      $announced = Get-AnnouncedBackup $text
      if ($announced) {
        $backupLineOk = Test-TrialBackupPath $announced
        if (-not $backupLineOk) {
          throw "Le dossier de sauvegarde annoncé n'est pas le dossier d'essai : $announced"
        }
      }
    }
    if (Test-Path -LiteralPath $trialBackup) {
      $zips = @(Get-ChildItem -LiteralPath $trialBackup -Filter 'sterio-sauvegarde-*.zip' -File -ErrorAction SilentlyContinue)
      if ($zips.Count -gt 0) {
        $zipOk = $true
      }
    }
    if ($logReady -and $backupLineOk -and $zipOk) {
      break
    }
    # L'archive automatique n'est pas écrite pour un cabinet vide.
    # On la demande une fois, seulement si le journal désigne déjà
    # le dossier d'essai.
    if ($text -and $logReady -and $backupLineOk -and -not $zipOk -and -not $backupAsked) {
      $remaining = [int]($deadline - (Get-Date)).TotalSeconds
      if ($remaining -lt 5) {
        break
      }
      $backupAsked = $true
      try {
        Request-TrialBackup $text
      } catch {
        Write-Step "Demande d'archive non aboutie : $($_.Exception.Message)"
      }
      continue
    }
    Start-Sleep -Seconds 2
  }
} catch {
  $waitError = $_
} finally {
  # 6. Arrêter le processus issu de ce dossier, même en cas d'échec.
  if ($started) {
    try {
      Stop-UnpackedSterio $exePath
    } catch {
      if ($null -eq $waitError) {
        $waitError = $_
      }
    }
  }
}

# 7. Aucun fichier nouveau, modifié, ni dossier créé dans les vraies sauvegardes.
if ($null -ne $photo) {
  $after = Get-BackupPhoto $realBackup
  Assert-SamePhoto $photo $after $realBackup
}

if ($null -ne $waitError) {
  throw $waitError
}

# 8. Le journal et l'archive doivent être dans le dossier d'essai.
if (-not $logReady) {
  throw "Le journal d'essai ne contient pas « Disponible sur http://127.0.0.1 » : $trialLog"
}
if (-not $backupLineOk) {
  throw "Le journal ne désigne pas un dossier qui se termine par Sterio-test\sauvegardes. Annoncé : $announced"
}
if (-not $zipOk) {
  throw "Aucune archive sterio-sauvegarde-*.zip dans $trialBackup."
}
Write-Step "Essai conforme. Archive dans $trialBackup. Journal : $trialLog."
# pwsh -Command reprend le dernier code natif. taskkill ne doit pas
# faire échouer une vérification déjà conforme.
exit 0
