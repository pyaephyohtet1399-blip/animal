# Downloads openly licensed animal photos from iNaturalist research-grade
# observations into datasets/raw/web/<kind>/ and appends source + license
# metadata to sources.csv (same columns as fetch_commons_images.ps1).
#
# Usage (from ml/):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/fetch_inaturalist_images.ps1 -Limit 25
param(
  [int]$Limit = 25,
  [string]$Only = ''
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'datasets\raw\web'
$sourcesPath = Join-Path $outDir 'sources.csv'
$headers = @{ 'User-Agent' = 'animal-detector-dataset/1.0 (local training research)' }
$allowedLicenses = @('cc0', 'cc-by', 'cc-by-sa')

$classes = [ordered]@{
  pig     = 'Domestic Pig'
  chicken = 'Domestic Chicken'
  duck    = 'Domestic Duck'
}
$onlyList = @($Only -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })

New-Item -ItemType Directory -Force $outDir | Out-Null
if (-not (Test-Path $sourcesPath)) {
  Set-Content -Path $sourcesPath -Value 'kind,file,title,creator,license,licenseVersion,source,landingUrl,imageUrl' -Encoding utf8
}

function CsvField([string]$value) {
  if ($null -eq $value) { return '' }
  if ($value -match '[",\r\n]') { return '"' + ($value -replace '"', '""') + '"' }
  return $value
}

foreach ($kind in $classes.Keys) {
  if ($onlyList.Count -gt 0 -and $onlyList -notcontains $kind) { continue }
  $kindDir = Join-Path $outDir $kind
  New-Item -ItemType Directory -Force $kindDir | Out-Null

  $taxon = [uri]::EscapeDataString($classes[$kind])
  $api = "https://api.inaturalist.org/v1/observations?taxon_name=$taxon&photos=true&photo_license=cc0,cc-by,cc-by-sa&quality_grade=research&order_by=votes&per_page=$Limit"
  Write-Host "[$kind] searching iNaturalist '$($classes[$kind])' ..."
  try {
    $resp = Invoke-RestMethod -Uri $api -Headers $headers -TimeoutSec 120
  } catch {
    Write-Warning "[$kind] search failed: $($_.Exception.Message)"
    continue
  }

  $saved = 0
  foreach ($obs in $resp.results) {
    if ($saved -ge $Limit) { break }
    foreach ($photo in $obs.photos) {
      if ($saved -ge $Limit) { break }
      if ($allowedLicenses -notcontains $photo.license_code) { continue }
      if (-not $photo.url) { continue }

      $file = "${kind}_inat$($photo.id).jpg"
      $dest = Join-Path $kindDir $file
      if (Test-Path $dest) { continue }

      $imageUrl = $photo.url -replace '/square\.', '/medium.'
      $body = $null
      try {
        $body = Invoke-WebRequest -Uri $imageUrl -Headers $headers -TimeoutSec 180 -UseBasicParsing
      } catch {
        $imageUrl = $photo.url
        try {
          $body = Invoke-WebRequest -Uri $imageUrl -Headers $headers -TimeoutSec 180 -UseBasicParsing
        } catch { }
      }
      if (-not $body) {
        Write-Warning "[$kind] download failed: $($photo.id)"
        continue
      }

      try {
        [System.IO.File]::WriteAllBytes($dest, $body.Content)
      } catch {
        Write-Warning "[$kind] write failed ($file): $($_.Exception.Message)"
        continue
      }

      $title = if ($obs.taxon -and $obs.taxon.preferred_common_name) { $obs.taxon.preferred_common_name } elseif ($obs.species_guess) { $obs.species_guess } else { '' }
      $line = (@(
          $kind,
          $file,
          [string]$title,
          [string]$photo.attribution,
          [string]$photo.license_code,
          '',
          'inaturalist',
          "https://www.inaturalist.org/observations/$($obs.id)",
          $imageUrl
        ) | ForEach-Object { CsvField $_ }) -join ','
      Add-Content -Path $sourcesPath -Value $line -Encoding utf8
      $saved += 1
      Start-Sleep -Milliseconds 250
    }
  }
  Write-Host "[$kind] downloaded $saved image(s)"
}

Write-Host 'done'
