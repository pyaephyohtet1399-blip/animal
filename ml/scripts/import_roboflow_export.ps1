# Imports a Roboflow YOLO export into ml/datasets/animal-detector/:
# - remaps class ids to the app's canonical order (ml/data.yaml)
# - splits images 70/20/10 into train/val/test when the export has no split
#
# Usage (from ml/):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/import_roboflow_export.ps1 -ZipPath "C:\Users\Lenovo\Downloads\livestock-detector.v1i.yolov8.zip"
param(
  [Parameter(Mandatory = $true)][string]$ZipPath
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dataset = Join-Path $root 'datasets\animal-detector'
$temp = Join-Path $env:TEMP 'roboflow_export_import'

# Roboflow export order -> canonical order (ml/data.yaml):
# roboflow: buffalo cattle chicken duck goat pig sheep
# canonical: cattle buffalo goat sheep pig chicken duck
$remap = @{ 0 = 1; 1 = 0; 2 = 5; 3 = 6; 4 = 2; 5 = 4; 6 = 3 }

if (Test-Path $temp) { Remove-Item $temp -Recurse -Force }
Expand-Archive -Path $ZipPath -DestinationPath $temp

foreach ($split in 'train', 'valid', 'test') {
  foreach ($sub in 'images', 'labels') {
    $dir = Join-Path $dataset "$sub\$(if ($split -eq 'valid') { 'val' } else { $split })"
    if (Test-Path $dir) { Get-ChildItem $dir -File | Remove-Item }
  }
}

$counts = @{ train = 0; val = 0; test = 0 }
$boxes = 0
$index = 0

$imageDirs = @()
foreach ($candidate in 'train', 'valid', 'test') {
  $dir = Join-Path $temp "$candidate\images"
  if (Test-Path $dir) { $imageDirs += [pscustomobject]@{ Split = $candidate; Dir = $dir } }
}

foreach ($source in $imageDirs) {
  $labelDir = Join-Path $temp "$($source.Split)\labels"
  foreach ($image in Get-ChildItem $source.Dir -File | Sort-Object Name) {
    # Keep an existing split when the export already has one; otherwise
    # deterministically assign 70/20/10 by position.
    $split = if ($imageDirs.Count -gt 1) {
      if ($source.Split -eq 'valid') { 'val' } else { $source.Split }
    } else {
      switch ($index % 10) {
        7 { 'val' }
        8 { 'val' }
        9 { 'test' }
        default { 'train' }
      }
    }
    $index += 1

    Copy-Item $image.FullName (Join-Path $dataset "images\$split")

    $labelPath = Join-Path $labelDir "$($image.BaseName).txt"
    if (-not (Test-Path $labelPath)) { continue }
    $lines = foreach ($line in Get-Content $labelPath) {
      if (-not $line.Trim()) { continue }
      $parts = $line.Trim() -split '\s+'
      if ($parts.Count -lt 5) { continue }
      $old = [int]$parts[0]
      if (-not $remap.ContainsKey($old)) { throw "unknown class id $old in $labelPath" }
      $parts[0] = "$($remap[$old])"
      $boxes += 1
      ($parts -join ' ')
    }
    if ($lines) {
      $labelOut = Join-Path $dataset "labels\$split\$($image.BaseName).txt"
      [System.IO.File]::WriteAllLines($labelOut, $lines, (New-Object System.Text.UTF8Encoding($false)))
    }
    $counts[$split] += 1
  }
}

"imported: train=$($counts.train) val=$($counts.val) test=$($counts.test) boxes=$boxes"
