$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path $PSScriptRoot)
New-Item -ItemType Directory -Force .wrangler/weather | Out-Null
$log = '.wrangler/weather/run-' + (Get-Date -Format 'ddd-HH') + '.log'
$ErrorActionPreference = 'Continue'
& node.exe --import tsx scripts/weather-local.mjs *> $log
exit $LASTEXITCODE
