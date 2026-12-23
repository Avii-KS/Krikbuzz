# Windows local pilot. Runs only against the current project.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
function Invoke-Checked([scriptblock] $Operation) {
    & $Operation
    if ($LASTEXITCODE -ne 0) { throw "Command failed with exit code $LASTEXITCODE" }
}
Invoke-Checked { node setup-env.mjs }
Invoke-Checked { docker compose config --quiet }
Invoke-Checked { npm.cmd ci }
Invoke-Checked { npm.cmd run build }
Invoke-Checked { npm.cmd test }
$existing = docker compose ps -a -q api
if ($LASTEXITCODE) { throw 'Docker unavailable' }
$priorTag=$env:KRIKBUZZ_TAG
$stage='release-'+(Get-Date -Format 'yyyyMMddHHmmss')
Invoke-Checked { docker compose up -d --wait db }
& .\backup.ps1
$priorURL=$env:TEST_URL
if ($existing) {
    $previous = docker inspect --format '{{.Image}}' $existing
    Invoke-Checked { docker image tag $previous "krikbuzz-local:before-$stage" }
}
try {
    $env:TEST_URL="http://127.0.0.1:3020,http://127.0.0.1:3021"
    $env:KRIKBUZZ_TAG=$stage
    Invoke-Checked { docker compose build api }
    try {
        Invoke-Checked { docker compose up -d --no-build --wait --wait-timeout 120 }
        Invoke-Checked { node docker-check.mjs }
        Invoke-Checked { node evaluation.mjs }
    } catch {
        if ($existing) {
            Write-Warning 'Reverting app image. Database changes remain in place.'
            $env:KRIKBUZZ_TAG="before-$stage"
            Invoke-Checked { docker compose up -d --no-build --wait --wait-timeout 120 }
        }
        throw
    }
    $target = if ($priorTag) { $priorTag } else { 'candidate' }
    Invoke-Checked { docker image tag "krikbuzz-local:$stage" "krikbuzz-local:$target" }
    Write-Output "Verified $stage at http://127.0.0.1:3020/match/demo"
} finally {
    $env:TEST_URL=$priorURL
    $env:KRIKBUZZ_TAG=$priorTag
}
