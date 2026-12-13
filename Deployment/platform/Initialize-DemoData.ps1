#Requires -Version 7.0
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Context)
$ErrorActionPreference = 'Stop'
$existing = kubectl --context $Context -n prod get secret demo-redis demo-mongo-init react-api-template-connections --ignore-not-found -o name
if ($LASTEXITCODE -or $existing) { throw 'Cannot initialize over an existing or inaccessible demo database configuration.' }
function New-DemoPassword {
    [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
}
function New-DemoSecret([string]$Name,[hashtable]$Fields) {
    $secret = @{apiVersion='v1';kind='Secret';metadata=@{name=$Name;namespace='prod'};stringData=$Fields}
    $secret | ConvertTo-Json -Depth 6 | kubectl --context $Context create -f -
    if ($LASTEXITCODE) { throw "Cannot create $Name." }
}
$db = New-DemoPassword
$cache = New-DemoPassword
New-DemoSecret 'demo-mongo-init' @{MONGO_INITDB_ROOT_USERNAME='demo-admin';MONGO_INITDB_ROOT_PASSWORD=(New-DemoPassword);DEMO_MONGO_PASSWORD=$db}
New-DemoSecret 'demo-redis' @{'redis.conf'="requirepass $cache`nsave `"`"`nappendonly no`nmaxmemory 128mb`nmaxmemory-policy allkeys-lru`n"}
New-DemoSecret 'react-api-template-connections' @{
    ConnectionStrings__MongoDB="mongodb://demo-api:$db@demo-mongo:27017/demo?authSource=demo"
    ConnectionStrings__Redis="demo-redis:6379,password=$cache,abortConnect=false"
}
kubectl --context $Context apply -f (Join-Path $PSScriptRoot 'demo-data.yaml')
if ($LASTEXITCODE) { throw 'Check demo data workloads.' }
