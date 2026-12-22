#Requires -Version 7.0
# Offline chart and Git preparation checks. No live cluster required.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$chart = Join-Path $PSScriptRoot 'helm'
$stable = '2026.12.10.0915'
$candidate = '2026.12.13.1430'
$tags = @('--set-string', "image.tag=$candidate")
helm lint $chart --strict --namespace apps @tags
if ($LASTEXITCODE) { throw 'Helm lint failed.' }

$direct = helm template sample $chart -n apps @tags --set ingress.previewAddress=192.0.2.124 --set 'ingress.proxySourceCidrs={192.0.2.20/32,192.0.2.201/32}'
if ($LASTEXITCODE -or ($direct -match '^kind: Ingress$').Count -ne 1 -or
    !($direct -join "`n").Contains('allocateLoadBalancerNodePorts: false') -or
    !($direct -join "`n").Contains('192.0.2.20/32') -or !($direct -join "`n").Contains('192.0.2.201/32')) { throw 'Private route is not restricted to the proxy.' }
helm template sample $chart -n apps @tags --set ingress.previewAddress=192.0.2.124 2>&1 | Out-Null
if (!$LASTEXITCODE) { throw 'Accepted a private route with no proxy filter.' }

function Assert-ReleaseRejected([scriptblock] $Run, [string] $Reason) {
    try { & $Run | Out-Null }
    catch {
        if ($_.Exception.Message -like "*$Reason*") { return }
        throw
    }
    throw "Expected rejection: $Reason"
}

foreach ($ns in 'test', 'preprod', 'prod', 'default') {
    helm template sample $chart -n $ns @tags 2>&1 | Out-Null
    if (!$LASTEXITCODE) { throw "Accepted unexpected namespace $ns" }
}
foreach ($invalid in 'image.digest=legacy', 'image.tag=latest') {
    helm template sample $chart -n apps @tags --set-string $invalid 2>&1 | Out-Null
    if (!$LASTEXITCODE) { throw "Accepted $invalid" }
}
$fixture = (New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) "rollouts-test-$([guid]::NewGuid())")).FullName
try {
    Copy-Item -LiteralPath $chart -Destination $fixture -Recurse
    foreach ($path in 'Deploy.ps1', 'Test-ReleaseTag.ps1') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $path) -Destination $fixture
    }
    $dir = New-Item -ItemType Directory -Path (Join-Path $fixture 'environments/prod')
    $file = Join-Path $dir 'release.json'
    $site = Join-Path $dir 'values.yaml'
    $deploy = Join-Path $fixture 'Deploy.ps1'
    '{"image":{"tag":""}}' | Set-Content -LiteralPath $file
    "ingress: {host: app.example.org}`nkeycloak: {url: https://auth.example.org}" | Set-Content -LiteralPath $site
    foreach ($bad in 'latest', '2026.02.29.0830', '2026.12.13.2400', '2026.1.13.0930') {
        Assert-ReleaseRejected { & $deploy -Action Bootstrap -Tag $bad -RenderOnly } 'Use an existing calendar'
    }
    Assert-ReleaseRejected { & $deploy -Tag $candidate } 'Bootstrap a known-good'
    & $deploy -Action Bootstrap -Tag $stable
    Assert-ReleaseRejected { & $deploy -Action Bootstrap -Tag $candidate } 'only for a new application'
    $before = Get-Content -Raw -LiteralPath $file
    $yaml = (& $deploy -Tag $candidate -RenderOnly) -join "`n"
    if ($before -ne (Get-Content -Raw -LiteralPath $file)) { throw 'Offline render changed Git values.' }
    $docs = $yaml -split '(?m)^---\s*$'
    $web = $docs -match 'kind: Rollout'
    if ($web.Count -ne 1 -or ($docs -match 'kind: Deployment').Count -ne 0 -or ($docs -match 'kind: Service').Count -ne 2 -or
        ($docs -match 'kind: Ingress').Count -ne 2 -or ($docs -match 'kind: PodDisruptionBudget').Count -ne 1) {
        throw 'Unexpected resource set.'
    }
    foreach ($item in @('activeService: react-api-template-active','previewService: react-api-template-preview',
        'autoPromotionEnabled: false','previewReplicaCount: 1','scaleDownDelaySeconds: 60',
        'Hangfire__RoleFile, value: /var/run/rollout/role', "metadata.labels['rollout-role']", 'topologySpreadConstraints:',
        "react-api-template:$candidate", ('Frontend__Version, value: "{0}"' -f $candidate), 'https://app.example.org')) {
        if (!$web[0].Contains($item)) { throw "Rollout is missing $item" }
    }
    foreach ($lane in 'active','preview') {
        $entry = if ($lane -eq 'active') { 'websecure' } else { 'webbeta' }
        $ingress = ($docs -match 'kind: Ingress' -match "name: react-api-template-$lane\s")
        $service = ($docs -match 'kind: Service' -match "name: react-api-template-$lane\s")
        if ($ingress.Count -ne 1 -or $service.Count -ne 1 -or !$service[0].Contains('app.kubernetes.io/component: web') -or
            !$ingress[0].Contains('host: "app.example.org"') -or !$ingress[0].Contains(('router.entrypoints: "{0}"' -f $entry)) -or
            !$ingress[0].Contains("service:`n                name: react-api-template-$lane`n")) { throw "Invalid route: $lane" }
    }
    & $deploy -Tag $candidate
    if ((Get-Content -Raw -LiteralPath $file | ConvertFrom-Json).image.tag -ne $candidate) { throw 'Candidate not updated.' }
    $off = helm template sample $chart -n apps @tags --set hangfire.runServer=false
    if ($LASTEXITCODE -or !($off -join "`n").Contains('Hangfire__RunServer, value: "false"')) { throw 'Hangfire off switch missing.' }
} finally {
    $root = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
    if ((Split-Path $fixture -Parent) -eq $root.TrimEnd([IO.Path]::DirectorySeparatorChar) -and
        (Split-Path $fixture -Leaf) -like 'rollouts-test-*') { Remove-Item -LiteralPath $fixture -Recurse -Force }
}
Write-Host 'Blue/green routes, image tags, embedded Hangfire and Git preparation passed.'
