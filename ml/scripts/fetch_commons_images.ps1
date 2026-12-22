# Downloads openly licensed animal photos into datasets/raw/web/<kind>/ and
# records the source + license in sources.csv.
#
# Uses the Openverse API (CC-licensed image index with license metadata).
# Falls back to the Openverse thumbnail proxy when the original host is not
# reachable from this machine.
#
# Usage (from ml/):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/fetch_commons_images.ps1 -Limit 20
param(
  [int]$Limit = 20,
  [int]$Page = 1,
  [string]$Only = ''
)

$onlyList = @($Only -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'datasets\raw\web'
$sourcesPath = Join-Path $outDir 'sources.csv'
$headers = @{ 'User-Agent' = 'animal-detector-dataset/1.0 (local training research)' }

$classes = [ordered]@{
  cattle  = @{ q = 'cattle cow'; match = '(?i)(cattle|cow|bull|ox|bovine)' }
  buffalo = @{ q = 'water buffalo'; match = '(?i)(buffalo)' }
  goat    = @{ q = 'domestic goat'; match = '(?i)(goat)' }
  sheep   = @{ q = 'sheep'; match = '(?i)(sheep|ewe|ram|lamb)' }
  pig     = @{ q = 'pig farm'; match = '(?i)(pig|swine|hog|sus )' }
  chicken = @{ q = 'free range chicken'; match = '(?i)(chicken|hen|rooster|gallus)' }
  duck    = @{ q = 'domestic duck'; match = '(?i)(duck|anas|mallard)' }
}

$skipTitle = '(?i)\b(map|diagram|distribution|range|skull|skeleton|anatomy|logo|chart|graph|drawing|painting|statue|sculpture|fetus|kidney|liver|testis|scrotal|egg|hatching|taxidermy|museum)\b'

New-Item -ItemType Directory -Force $outDir | Out-Null

function CsvField([string]$value) {
  if ($null -eq $value) { return '' }
  if ($value -match '[",\r\n]') { return '"' + ($value -replace '"', '""') + '"' }
  return $value
}

function Get-ImageExtension([string]$contentType) {
  switch -Wildcard ($contentType) {
    'image/png*' { return '.png' }
    'image/webp*' { return '.webp' }
    'image/gif*' { return '.gif' }
    default { return '.jpg' }
  }
}

if (-not (Test-Path $sourcesPath)) {
  Set-Content -Path $sourcesPath -Value 'kind,file,title,creator,license,licenseVersion,source,landingUrl,imageUrl' -Encoding utf8
}

foreach ($kind in $classes.Keys) {
  if ($onlyList.Count -gt 0 -and $onlyList -notcontains $kind) { continue }
  $spec = $classes[$kind]
  $kindDir = Join-Path $outDir $kind
  New-Item -ItemType Directory -Force $kindDir | Out-Null

  $q = [uri]::EscapeDataString($spec.q)
  $api = "https://api.openverse.org/v1/images/?q=$q&license=cc0,pdm,by,by-sa&page_size=$Limit&page=$Page"
  Write-Host "[$kind] searching '$($spec.q)' (page $Page) ..."
  try {
    $resp = Invoke-RestMethod -Uri $api -Headers $headers -TimeoutSec 120
  } catch {
    Write-Warning "[$kind] search failed: $($_.Exception.Message)"
    continue
  }

  $saved = 0
  foreach ($item in $resp.results) {
    if ($saved -ge $Limit) { break }
    if (-not $item.url) { continue }
    $title = [string]$item.title
    if ($title -match $skipTitle -or $title -notmatch $spec.match) { continue }
    $idShort = if ($item.id.Length -ge 8) { $item.id.Substring(0, 8) } else { $item.id }
    if (Get-ChildItem $kindDir -Filter "${kind}_$idShort.*" -ErrorAction SilentlyContinue) { continue }

    $imageUrl = $item.url
    $body = $null
    try {
      $body = Invoke-WebRequest -Uri $imageUrl -Headers $headers -TimeoutSec 180 -UseBasicParsing
    } catch { }
    if (-not $body -and $item.thumbnail) {
      try {
        $imageUrl = $item.thumbnail
        $body = Invoke-WebRequest -Uri $imageUrl -Headers $headers -TimeoutSec 180 -UseBasicParsing
      } catch { }
    }
    if (-not $body) {
      Write-Warning "[$kind] download failed: $($item.title)"
      continue
    }

    $ext = Get-ImageExtension ([string]$body.Headers['Content-Type'])
    $file = "${kind}_$idShort$ext"
    try {
      [System.IO.File]::WriteAllBytes((Join-Path $kindDir $file), $body.Content)
    } catch {
      Write-Warning "[$kind] write failed ($file): $($_.Exception.Message)"
      continue
    }

    $line = (@(
        $kind,
        $file,
        [string]$item.title,
        [string]$item.creator,
        [string]$item.license,
        [string]$item.license_version,
        [string]$item.source,
        [string]$item.foreign_landing_url,
        $imageUrl
      ) | ForEach-Object { CsvField $_ }) -join ','
    Add-Content -Path $sourcesPath -Value $line -Encoding utf8
    $saved += 1
    Start-Sleep -Milliseconds 250
  }
  Write-Host "[$kind] downloaded $saved image(s)"
}

Write-Host 'done'
