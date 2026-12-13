#Requires -Version 7.0
# For an existing Traefik without ingressEndpoint.publishedService.
param([Parameter(Mandatory)][string]$Context)
$ErrorActionPreference = 'Stop'
$service = kubectl --context $Context -n proxy get svc traefik-service -o json | ConvertFrom-Json
$ingress = kubectl --context $Context -n prod get ingress react-api-template-active -o json | ConvertFrom-Json
if ($service.status.loadBalancer.ingress.ip -ne '10.0.1.120' -or
    $ingress.spec.rules[0].host -ne 'demo.elyspio.fr' -or $ingress.spec.ingressClassName -ne 'traefik') { throw 'Unexpected route' }
if ($ingress.status.loadBalancer.ingress) { return }
$version = kubectl --context $Context -n prod get rollout react-api-template -o jsonpath='{.spec.template.metadata.labels.app\.kubernetes\.io/version}'
$config = Invoke-WebRequest http://10.0.1.120:443/conf.js -Headers @{Host='demo.elyspio.fr'} -TimeoutSec 6
if (!$version -or !$config.Content.Contains($version)) { throw 'Verify the active version first.' }
$patch = @{status=@{loadBalancer=@{ingress=@(@{ip=$service.status.loadBalancer.ingress[0].ip})}}} | ConvertTo-Json -Depth 6 -Compress
kubectl --context $Context -n prod patch ingress react-api-template-active --subresource=status --type=merge -p $patch
if ($LASTEXITCODE) { throw 'Failed to publish the Ingress address.' }
