#Requires -Version 7.0
# Prepare the release tracked by Argo CD. No Helm install, Git push or cluster mutation.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Tag,
    [ValidateSet('Bootstrap', 'Candidate')][string] $Action = 'Candidate',
    [switch] $RenderOnly
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Test-ReleaseTag.ps1')
Assert-ReleaseTag $Tag

$release = 'react-api-template'
$chart = Join-Path $PSScriptRoot 'helm'
$site = Join-Path $PSScriptRoot 'environments/prod/values.yaml'
$file = Join-Path $PSScriptRoot 'environments/prod/release.json'
$values = Get-Content -Raw -LiteralPath $file | ConvertFrom-Json
if ($Action -eq 'Bootstrap' -and $values.image.tag) { throw 'Bootstrap is only for a new application.' }
if ($Action -eq 'Candidate' -and !$values.image.tag) { throw 'Bootstrap a known-good release first.' }
$values.image.tag = $Tag

$temp = "$file.$([guid]::NewGuid()).tmp"
try {
    $values | ConvertTo-Json -Depth 10 | Set-Content -Encoding utf8NoBOM -LiteralPath $temp
    $options = @('template', $release, $chart, '--namespace', 'apps', '-f', $site, '-f', $temp)
    if (!$RenderOnly) { $options += @('--set', 'requireSite=true') }
    $manifest = helm @options
    if ($LASTEXITCODE) { throw 'Invalid release. Check the site values and image tag.' }
    if ($RenderOnly) { $manifest; return }

    [IO.File]::Move($temp, $file, $true)
    Write-Host "Prepared $Action in $file (web $Tag)."
    Write-Host 'Review, commit and push to the branch tracked by Argo CD.'
} finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp }
}
