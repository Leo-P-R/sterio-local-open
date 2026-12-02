# Test d'installation du paquet Microsoft Store sur le poste Windows.
#
# Le fichier dans release/ reste non signé : c'est celui que le Store
# signe. Ce script en copie un exemplaire, le signe avec un certificat
# jetable dont le sujet est exactement l'éditeur du manifeste, l'installe,
# vérifie que l'application démarre et que ses données vont dans le
# dossier du paquet, vérifie que Documents n'est pas redirigé dans ce
# dossier, puis désinstalle.
#
# Le certificat n'est pas archivé. Il ne quitte pas ce poste.

$ErrorActionPreference = 'Stop'

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $repoRoot

function Write-Step([string]$Message) {
  Write-Host "[sterio] $Message"
}

function Read-Expected {
  $json = & node (Join-Path $repoRoot 'desktop\scripts\print-store-identity.mjs')
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($json)) {
    throw "Impossible de lire l'identité Store depuis le dépôt."
  }
  return ($json | ConvertFrom-Json)
}

function Read-ManifestText([string]$AppxPath) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [System.IO.Compression.ZipFile]::OpenRead($AppxPath)
  try {
    $entry = $zip.GetEntry('AppxManifest.xml')
    if (-not $entry) {
      throw "AppxManifest.xml est absent de $AppxPath."
    }
    $reader = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
    try {
      return $reader.ReadToEnd()
    } finally {
      $reader.Dispose()
    }
  } finally {
    $zip.Dispose()
  }
}

# GetElementsByTagName ignore le namespace par défaut du manifeste.
# SelectSingleNode avec un XmlNamespaceManager n'a pas la bonne surcharge
# sous PowerShell.
function Get-FirstByName($Node, [string]$LocalName) {
  $list = $Node.GetElementsByTagName($LocalName)
  if ($null -eq $list -or $list.Count -lt 1) {
    throw "Élément $LocalName absent du manifeste."
  }
  return $list.Item(0)
}

function Get-ManifestAttribute($Node, [string]$Name) {
  $value = $Node.GetAttribute($Name)
  if ([string]::IsNullOrEmpty($value)) {
    throw "Attribut $Name absent sur $($Node.LocalName)."
  }
  return $value
}

$expected = Read-Expected
$appx = Join-Path $repoRoot (Join-Path 'release' $expected.fileName)
if (-not (Test-Path -LiteralPath $appx)) {
  throw "Paquet introuvable : $appx"
}

$releaseNames = Get-ChildItem -LiteralPath (Join-Path $repoRoot 'release') -File | Select-Object -ExpandProperty Name
$forbidden = @($releaseNames | Where-Object {
  $_ -match '\.(exe|msi|msix|blockmap)$' -or $_ -eq 'latest.yml' -or $_ -like 'latest-*'
})
if ($forbidden.Count -gt 0) {
  throw "Fichier de distribution inattendu : $($forbidden -join ', ')"
}

Write-Step "Manifeste de $($expected.fileName)"
$manifestText = Read-ManifestText $appx
$manifest = New-Object System.Xml.XmlDocument
$manifest.PreserveWhitespace = $true
$manifest.LoadXml($manifestText)

$identity = Get-FirstByName $manifest 'Identity'
$properties = Get-FirstByName $manifest 'Properties'
$application = Get-FirstByName $manifest 'Application'
$resource = Get-FirstByName $manifest 'Resource'
$displayName = (Get-FirstByName $properties 'DisplayName').InnerText
$publisherDisplay = (Get-FirstByName $properties 'PublisherDisplayName').InnerText

function Assert-Equal([string]$Label, [string]$Actual, [string]$Wanted) {
  if ($Actual -cne $Wanted) {
    throw "$Label : « $Actual » au lieu de « $Wanted »."
  }
}

$identityName = Get-ManifestAttribute $identity 'Name'
$identityPublisher = Get-ManifestAttribute $identity 'Publisher'
$identityArch = Get-ManifestAttribute $identity 'ProcessorArchitecture'
$identityVersion = Get-ManifestAttribute $identity 'Version'
$applicationId = Get-ManifestAttribute $application 'Id'
$language = Get-ManifestAttribute $resource 'Language'

Assert-Equal 'Identity.Name' $identityName $expected.identityName
Assert-Equal 'Identity.Publisher' $identityPublisher $expected.publisher
Assert-Equal 'Identity.ProcessorArchitecture' $identityArch 'x64'
Assert-Equal 'Identity.Version' $identityVersion $expected.storeVersion
Assert-Equal 'DisplayName' $displayName $expected.displayName
Assert-Equal 'PublisherDisplayName' $publisherDisplay $expected.publisherDisplayName
Assert-Equal 'Application.Id' $applicationId $expected.applicationId
Assert-Equal 'Resource.Language' $language $expected.language

if ($identityVersion -notmatch '\.0$') {
  throw "La version Store doit se terminer par .0 : $identityVersion"
}
if ($manifestText -notmatch 'runFullTrust') {
  throw 'La capacité runFullTrust est absente.'
}
if ($manifestText -match 'internetClient') {
  throw 'La capacité internetClient ne doit pas être déclarée.'
}

$hashBefore = (Get-FileHash -LiteralPath $appx -Algorithm SHA256).Hash
$work = Join-Path $env:TEMP 'sterio-appx-ci'
if (Test-Path -LiteralPath $work) {
  Remove-Item -LiteralPath $work -Recurse -Force
}
New-Item -ItemType Directory -Path $work | Out-Null
$signed = Join-Path $work 'Sterio-signed.appx'
$pfx = Join-Path $work 'sterio-ci.pfx'
$cer = Join-Path $work 'sterio-ci.cer'
Copy-Item -LiteralPath $appx -Destination $signed
$passwordPlain = [Guid]::NewGuid().ToString('N')
$password = ConvertTo-SecureString -String $passwordPlain -Force -AsPlainText

$installed = $false
$packageFullName = $null
$certThumb = $null
$probeFile = $null

try {
  Write-Step "Certificat auto-signé, sujet $($expected.publisher)"
  $cert = New-SelfSignedCertificate `
    -Type Custom `
    -Subject $expected.publisher `
    -KeyUsage DigitalSignature `
    -FriendlyName 'Sterio CI' `
    -CertStoreLocation 'Cert:\CurrentUser\My' `
    -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
  $certThumb = $cert.Thumbprint
  if ($cert.Subject -cne $expected.publisher) {
    throw "Le sujet du certificat est « $($cert.Subject) », pas « $($expected.publisher) »."
  }
  Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $password | Out-Null
  Export-Certificate -Cert $cert -FilePath $cer | Out-Null
  Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' | Out-Null
  Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null

  $kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
  $signtool = Get-ChildItem -Path $kits -Filter signtool.exe -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match '\\x64\\signtool.exe$' } |
    Sort-Object FullName -Descending |
    Select-Object -First 1
  if (-not $signtool) {
    throw "signtool.exe est introuvable sous $kits."
  }
  Write-Step "Signature de la copie avec $($signtool.FullName)"
  & $signtool.FullName sign /fd SHA256 /f $pfx /p $passwordPlain $signed
  if ($LASTEXITCODE -ne 0) {
    throw "signtool a quitté avec le code $LASTEXITCODE."
  }

  $unlock = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock'
  if (-not (Test-Path $unlock)) {
    New-Item -Path $unlock -Force | Out-Null
  }
  New-ItemProperty -Path $unlock -Name AllowAllTrustedApps -PropertyType DWord -Value 1 -Force | Out-Null
  New-ItemProperty -Path $unlock -Name AllowDevelopmentWithoutDevLicense -PropertyType DWord -Value 1 -Force | Out-Null

  Write-Step 'Installation'
  Add-AppxPackage -Path $signed
  $installedPackage = Get-AppxPackage -Name $expected.identityName
  if (-not $installedPackage) {
    throw "Le paquet $($expected.identityName) n'est pas installé."
  }
  $installed = $true
  $packageFullName = $installedPackage.PackageFullName
  $family = $installedPackage.PackageFamilyName
  Write-Step "Installé : $packageFullName ($family)"

  $exe = Get-ChildItem -LiteralPath $installedPackage.InstallLocation -Filter 'Sterio.exe' -Recurse |
    Select-Object -First 1
  if (-not $exe) {
    throw "Sterio.exe est introuvable dans $($installedPackage.InstallLocation)."
  }
  Write-Step "Lancement de $($exe.FullName)"
  # La variable est lue par l'application, qui écrit alors un fichier
  # dans son dossier de sauvegarde. C'est cet écrit, pas un script lancé
  # à côté, qui prouve que Documents n'est pas redirigé.
  $env:STERIO_BACKUP_PROBE = '1'
  # Le process enfant hérite de l'environnement. La sonde écrit un PDF
  # dans impressions/ et journalise le chemin que l'Explorateur voit.
  $env:STERIO_PRINT_PROBE = '1'
  Start-Process -FilePath $exe.FullName | Out-Null

  $dataDir = Join-Path $env:LOCALAPPDATA "Packages\$family\LocalCache\Roaming\Sterio\sterio-data"
  $log = Join-Path $dataDir 'logs\sterio.log'
  $deadline = (Get-Date).AddSeconds(180)
  $started = $false
  while ((Get-Date) -lt $deadline) {
    if (Test-Path -LiteralPath $log) {
      $text = Get-Content -LiteralPath $log -Raw -ErrorAction SilentlyContinue
      if ($text -and $text.Contains('Disponible sur http://127.0.0.1')) {
        $started = $true
        break
      }
    }
    Start-Sleep -Seconds 2
  }
  if (-not $started) {
    $outside = Join-Path $env:APPDATA 'Sterio\sterio-data'
    $seen = @(Get-ChildItem -LiteralPath (Join-Path $env:LOCALAPPDATA "Packages\$family") -Recurse -Filter 'sterio.log' -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty FullName)
    $hint = "Journal attendu : $log"
    if ($seen.Count -gt 0) {
      $hint = "$hint. Journaux trouvés dans le paquet : $($seen -join ', ')"
    }
    if (Test-Path -LiteralPath $outside) {
      $hint = "$hint. Des données ont été écrites hors du paquet : $outside"
    }
    throw "L'application n'a pas démarré dans le dossier du paquet. $hint"
  }
  if (Test-Path -LiteralPath (Join-Path $env:APPDATA 'Sterio\sterio-data\logs\sterio.log')) {
    throw 'Les données sont aussi dans le Roaming réel : la virtualisation du paquet ne les contient pas seules.'
  }
  Write-Step "Données dans $dataDir"

  $logText = Get-Content -LiteralPath $log -Raw
  $visibleMatch = [regex]::Match($logText, 'Dossier visible : (.+)')
  if (-not $visibleMatch.Success) {
    throw "Le journal ne donne pas le dossier visible. Extrait : $($logText.Substring([Math]::Max(0, $logText.Length - 500)))"
  }
  $visibleDir = $visibleMatch.Groups[1].Value.Trim()
  Write-Step "Dossier visible : $visibleDir"
  if ($visibleDir -notmatch '\\Packages\\Strio\.Strio_.+\\LocalCache\\Roaming\\Sterio\\sterio-data$') {
    throw "Le dossier affiché n'est pas celui du paquet : $visibleDir"
  }
  if (-not (Test-Path -LiteralPath $visibleDir)) {
    throw "Le dossier affiché n'existe pas pour l'Explorateur : $visibleDir"
  }
  $backupMatch = [regex]::Match($logText, 'Dossier de sauvegarde : (.+)')
  if (-not $backupMatch.Success) {
    throw 'Le journal ne donne pas le dossier de sauvegarde.'
  }
  $backupDir = $backupMatch.Groups[1].Value.Trim()
  Write-Step "Sauvegardes annoncées : $backupDir"
  if ($backupDir -match '\\Packages\\') {
    throw "Le dossier de sauvegarde est dans le paquet : $backupDir"
  }
  if ($backupDir -notmatch '\\Sterio\\Sauvegardes$') {
    throw "Le dossier de sauvegarde n'est pas …\Sterio\Sauvegardes : $backupDir"
  }

  if ($logText -notmatch 'Sonde de sauvegarde') {
    throw "L'application n'a pas écrit la sonde. Extrait du journal : $($logText.Substring([Math]::Max(0, $logText.Length - 800)))"
  }
  $probeFile = Join-Path $backupDir 'sterio-sonde-ci.txt'
  Write-Step "Sonde annoncée dans le journal, fichier attendu : $probeFile"
  if (-not (Test-Path -LiteralPath $probeFile)) {
    $found = @(Get-ChildItem -Path $env:LOCALAPPDATA, $env:USERPROFILE -Recurse -Filter 'sterio-sonde-ci.txt' -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty FullName)
    $where = if ($found.Count -gt 0) { $found -join ', ' } else { 'introuvable' }
    throw "La sonde n'est pas dans Documents ($probeFile). Autres emplacements : $where"
  }
  $redirected = Get-ChildItem -LiteralPath (Join-Path $env:LOCALAPPDATA "Packages\$family") `
    -Recurse -Filter 'sterio-sonde-ci.txt' -ErrorAction SilentlyContinue
  if ($redirected) {
    throw "Documents est redirigé dans le paquet : $($redirected.FullName -join ', ')"
  }
  Write-Step "Documents n'est pas redirigé dans le paquet."

  # Le fichier au chemin réel est la preuve. On n'attend pas qu'un
  # lecteur PDF s'ouvre : la CI peut ne pas en avoir.
  $printDeadline = (Get-Date).AddSeconds(60)
  $printPath = $null
  while ((Get-Date) -lt $printDeadline) {
    $printLog = Get-Content -LiteralPath $log -Raw -ErrorAction SilentlyContinue
    if ($printLog) {
      $printMatch = [regex]::Match($printLog, '\[sterio\] Impression sonde : (.+)')
      if ($printMatch.Success) {
        $printPath = $printMatch.Groups[1].Value.Trim()
        break
      }
    }
    Start-Sleep -Seconds 2
  }
  if ([string]::IsNullOrWhiteSpace($printPath)) {
    throw "Le journal ne contient pas la ligne d'impression sonde."
  }
  Write-Step "Impression sonde : $printPath"
  if ($printPath -notlike '*\Packages\*' -or $printPath -notlike '*\LocalCache\Roaming\Sterio\sterio-data\impressions\*') {
    throw "Le PDF d'impression n'est pas dans le dossier du paquet : $printPath"
  }
  if (-not (Test-Path -LiteralPath $printPath)) {
    throw "Le PDF d'impression n'est pas visible à ce chemin : $printPath"
  }
  $printStream = [System.IO.File]::Open(
    $printPath,
    [System.IO.FileMode]::Open,
    [System.IO.FileAccess]::Read,
    [System.IO.FileShare]::ReadWrite
  )
  try {
    $printHeader = New-Object byte[] 4
    $printRead = $printStream.Read($printHeader, 0, 4)
  } finally {
    $printStream.Dispose()
  }
  if ($printRead -ne 4) {
    throw "Le fichier d'impression est trop court : $printPath"
  }
  $printMagic = [System.Text.Encoding]::ASCII.GetString($printHeader)
  if ($printMagic -ne '%PDF') {
    throw "Le fichier d'impression ne commence pas par %PDF : $printPath"
  }
  Write-Step "Le PDF d'impression est visible au chemin réel du paquet."

  Get-Process -Name 'Sterio' -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Seconds 2
  Write-Step 'Désinstallation'
  Remove-AppxPackage -Package $packageFullName
  $installed = $false
  $still = Get-AppxPackage -Name $expected.identityName
  if ($still) {
    throw 'Le paquet est encore installé après désinstallation.'
  }
  if (-not (Test-Path -LiteralPath $probeFile)) {
    throw 'La désinstallation a supprimé la sauvegarde dans Documents.'
  }
  Write-Step 'Désinstallé. La sonde dans Documents est toujours là.'
} finally {
  Remove-Item -Path 'Env:STERIO_PRINT_PROBE' -ErrorAction SilentlyContinue
  Get-Process -Name 'Sterio' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  if ($installed -and $packageFullName) {
    Remove-AppxPackage -Package $packageFullName -ErrorAction SilentlyContinue
  }
  if ($probeFile -and (Test-Path -LiteralPath $probeFile)) {
    Remove-Item -LiteralPath $probeFile -Force -ErrorAction SilentlyContinue
  }
  $probeScriptLeft = Join-Path $env:ProgramData 'sterio-sonde-ci.ps1'
  if (Test-Path -LiteralPath $probeScriptLeft) {
    Remove-Item -LiteralPath $probeScriptLeft -Force -ErrorAction SilentlyContinue
  }
  if ($certThumb) {
    Get-ChildItem -Path 'Cert:\CurrentUser\My', 'Cert:\LocalMachine\Root', 'Cert:\LocalMachine\TrustedPeople' -ErrorAction SilentlyContinue |
      Where-Object { $_.Thumbprint -eq $certThumb } |
      Remove-Item -ErrorAction SilentlyContinue
  }
  if (Test-Path -LiteralPath $work) {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
  }
}

$hashAfter = (Get-FileHash -LiteralPath $appx -Algorithm SHA256).Hash
if ($hashBefore -ne $hashAfter) {
  throw 'Le paquet non signé a été modifié par le test.'
}
Write-Step 'Le fichier publié est resté non signé.'
