# Downloads more openly licensed animal photos from iNaturalist into
# datasets/raw/web-batch2/<kind>/ until the combined total reaches -Total
# (counted together with datasets/raw/web). License metadata is appended to
# datasets/raw/web-batch2/sources.csv.
#
# Usage (from ml/):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/fetch_more_images.ps1 -Total 640
param(
  [int]$Total = 640,
  [string]$Only = ''
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$outRoot = Join-Path $root 'datasets\raw\web-batch2'
$existingRoot = Join-Path $root 'datasets\raw\web'
$sourcesPath = Join-Path $outRoot 'sources.csv'
$headers = @{ 'User-Agent' = 'animal-detector-dataset/1.0 (local training research)' }
$allowedLicenses = @('cc0', 'cc-by', 'cc-by-sa')

$classes = [ordered]@{
  cattle  = 'Domestic Cattle'
  buffalo = 'Water Buffalo'
  goat    = 'Domestic Goat'
  sheep   = 'Domestic Sheep'
  pig     = 'Domestic Pig'
  chicken = 'Domestic Chicken'
  duck    = 'Domestic Duck'
}
$onlyList = @($Only -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })

New-Item -ItemType Directory -Force $outRoot | Out-Null
if (-not (Test-Path $sourcesPath)) {
  Set-Content -Path $sourcesPath -Value 'kind,file,title,creator,license,licenseVersion,source,landingUrl,imageUrl' -Encoding utf8
}

function CsvField([string]$value) {
  if ($null -eq $value) { return '' }
  if ($value -match '[",\r\n]') { return '"' + ($value -replace '"', '""') + '"' }
  return $value
}

$perClass = [math]::Floor($Total / $classes.Count)

foreach ($kind in $classes.Keys) {
  if ($onlyList.Count -gt 0 -and $onlyList -notcontains $kind) { continue }

  $kindDir = Join-Path $outRoot $kind
  New-Item -ItemType Directory -Force $kindDir | Out-Null

  $existing = 0
  foreach ($dir in @((Join-Path $existingRoot $kind), $kindDir)) {
    if (Test-Path $dir) { $existing += (Get-ChildItem $dir -File).Count }
  }
  $needed = $perClass - $existing
  if ($needed -le 0) {
    Write-Host "[$kind] already $existing (target $perClass) - nothing to do"
    continue
  }

  $taxon = [uri]::EscapeDataString($classes[$kind])
  Write-Host "[$kind] have $existing, fetching $needed of $perClass ..."
  $saved = 0
  $page = 1
  while ($saved -lt $needed -and $page -le 8) {
    $api = "https://api.inaturalist.org/v1/observations?taxon_name=$taxon&photos=true&photo_license=cc0,cc-by,cc-by-sa&quality_grade=research&nelat=30&nelng=110&swlat=5&swlng=88&per_page=30&page=$page"
    try {
      $resp = Invoke-RestMethod -Uri $api -Headers $headers -TimeoutSec 120
    } catch {
      Write-Warning "[$kind] search page $page failed: $($_.Exception.Message)"
      break
    }
    if (-not $resp.results -or $resp.results.Count -eq 0) { break }

    foreach ($obs in $resp.results) {
      if ($saved -ge $needed) { break }
      foreach ($photo in $obs.photos) {
        if ($saved -ge $needed) { break }
        if ($allowedLicenses -notcontains $photo.license_code) { continue }
        if (-not $photo.url) { continue }

        $file = "${kind}_inat$($photo.id).jpg"
        $dest = Join-Path $kindDir $file
        if (Test-Path $dest) { continue }

        $body = $null
        $imageUrl = $photo.url -replace '/square\.', '/large.'
        try {
          $body = Invoke-WebRequest -Uri $imageUrl -Headers $headers -TimeoutSec 180 -UseBasicParsing
        } catch {
          $imageUrl = $photo.url -replace '/square\.', '/medium.'
          try {
            $body = Invoke-WebRequest -Uri $imageUrl -Headers $headers -TimeoutSec 180 -UseBasicParsing
          } catch { }
        }
        if (-not $body) { continue }

        try {
          [System.IO.File]::WriteAllBytes($dest, $body.Content)
        } catch { continue }

        $title = if ($obs.taxon -and $obs.taxon.preferred_common_name) {
          $obs.taxon.preferred_common_name
        } elseif ($obs.species_guess) {
          $obs.species_guess
        } else { '' }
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
        Start-Sleep -Milliseconds 200
      }
    }
    $page += 1
  }
  Write-Host "[$kind] downloaded $saved, now $($existing + $saved) (target $perClass)"
}

Write-Host 'done'
