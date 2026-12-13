#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Tag,
    [ValidatePattern('^[a-z0-9][a-z0-9.:-]*(/[a-z0-9._-]+)+$')]
    [string] $Repository = 'registry.example.invalid/team/react-api-template',
    [switch] $Push
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
. (Join-Path $PSScriptRoot 'Test-ReleaseTag.ps1')
Assert-ReleaseTag $Tag
$image = "${Repository}:$Tag"
$registry, $name = $Repository.Split('/', 2)
$root = Split-Path $PSScriptRoot -Parent
$archive = Join-Path ([IO.Path]::GetTempPath()) "release-$([guid]::NewGuid()).tar.gz"
Push-Location $root
try {
    pnpm --dir Example.Front install --frozen-lockfile
    if ($LASTEXITCODE) { throw 'Dependency installation failed.' }
    pnpm --dir Example.Front run build
    if ($LASTEXITCODE) { throw 'Frontend build failed.' }
    dotnet publish Example.Api/Example.Api.Web -c Release --os linux --arch x64 /t:PublishContainer `
        -p:IncludeFrontend=true "-p:ContainerRepository=$name" "-p:ContainerImageTag=$Tag" "-p:ContainerArchiveOutputPath=$archive"
    if ($LASTEXITCODE) { throw 'Container packaging failed.' }
    docker load --input $archive
    if ($LASTEXITCODE) { throw 'Container import failed.' }
    docker tag "${name}:$Tag" $image
    if ($LASTEXITCODE) { throw 'Container tagging failed.' }
    if ($Push) {
        if ($registry -notmatch '[.:]' -and $registry -ne 'localhost') { throw 'Supply an explicit registry hostname.' }
        $lookup = docker manifest inspect $image 2>&1
        if ($LASTEXITCODE -eq 0) { throw "Tag already published: $image. Promote the existing image." }
        if (($lookup -join ' ') -notmatch 'no such manifest|manifest unknown|MANIFEST_UNKNOWN') {
            throw "Could not verify tag availability for $image. Check registry access."
        }
        docker push $image
        if ($LASTEXITCODE) { throw 'Registry push failed.' }
    }
    Write-Host "Image: $image"
} finally {
    if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive }
    Pop-Location
}
