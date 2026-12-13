#Requires -Version 7.0
param([Parameter(Mandatory)][string]$Context)
$ErrorActionPreference = 'Stop'
if ((kubectl --context $Context -n demo-ci get secret runner --ignore-not-found -o name)) { throw 'Already registered' }
if ($LASTEXITCODE) { throw 'Check demo-ci namespace' }
$token = (tea api -l elylan /repos/elyspio/react-api-demo/actions/runners/registration-token | ConvertFrom-Json).token
if (!$token) { throw 'Missing repository runner token' }
$image = 'registry.elylan/elyspio/forgejo-ci-react-api:11.0.101-5'
$file = $token | docker run --rm -i $image bash -ec 'read -r token; forgejo-runner register --no-interactive --instance https://git.dev.elylan --name demo-k3s --labels demo-k3s:host --token "${token%[[:space:]]}" >/dev/null 2>&1; cat .runner'
if ($LASTEXITCODE -or !($file -join "" | ConvertFrom-Json).token) { throw 'Registration failed' }
@{apiVersion='v1'; kind='Secret'; metadata=@{name='runner';namespace='demo-ci'}
  stringData=@{'.runner'=($file -join "`n")}} | ConvertTo-Json -Depth 4 -Compress | kubectl --context $Context create -f -
if ($LASTEXITCODE) { throw 'Cannot persist runner identity' }
