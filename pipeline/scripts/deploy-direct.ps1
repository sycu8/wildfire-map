param(
  [Parameter(Mandatory = $true)][string]$ExpectedCommit,
  [switch]$UseOAuth,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$originalLocation = Get-Location
$savedApiToken = $env:CLOUDFLARE_API_TOKEN
$savedCfToken = $env:CF_API_TOKEN
function Assert-Exit($step) { if ($LASTEXITCODE -ne 0) { throw "$step failed ($LASTEXITCODE)" } }
try {
  Set-Location $repoRoot
  $head = (git rev-parse HEAD).Trim()
  Assert-Exit 'Read commit'
  if ($head -ne $ExpectedCommit) { throw 'Checkout does not match ExpectedCommit' }
  $sourceChanges = git status --porcelain -- shared pipeline/src pipeline/migrations pipeline/wrangler.jsonc web/src web/index.html
  if ($sourceChanges) { throw 'Commit source changes before deployment' }
  if ($UseOAuth) {
    Remove-Item Env:CLOUDFLARE_API_TOKEN -ErrorAction SilentlyContinue
    Remove-Item Env:CF_API_TOKEN -ErrorAction SilentlyContinue
  }
  Set-Location (Join-Path $repoRoot 'pipeline')
  npx.cmd --yes --package node@22 node node_modules/wrangler/bin/wrangler.js types
  Assert-Exit 'Worker types'
  npx.cmd tsc --noEmit
  Assert-Exit 'Pipeline typecheck'
  Set-Location (Join-Path $repoRoot 'web')
  $env:VITE_TERRAIN_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
  npx.cmd --yes --package node@22 -c 'npm run build'
  Assert-Exit 'Web build'
  Set-Location (Join-Path $repoRoot 'pipeline')
  npx.cmd --yes --package node@22 node node_modules/wrangler/bin/wrangler.js deploy --dry-run
  Assert-Exit 'Deployment packaging'
  if (!$DryRun) {
    npx.cmd --yes --package node@22 node node_modules/wrangler/bin/wrangler.js deploy
    Assert-Exit 'Wrangler deployment'
    foreach ($route in @('/health', '/api/meta', '/')) {
      $reply = Invoke-WebRequest -Uri ("https://firetrace.orangecloud.vn" + $route) -TimeoutSec 45
      if ($reply.StatusCode -ne 200) { throw "Post-deployment check failed: $route" }
    }
  }
} finally {
  $env:CLOUDFLARE_API_TOKEN = $savedApiToken
  $env:CF_API_TOKEN = $savedCfToken
  Set-Location $originalLocation
}
