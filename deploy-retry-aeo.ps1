$ErrorActionPreference = 'Continue'

$repo = 'C:\Users\Apple\Downloads\Telegram Desktop\UoK\open-seo'
$log = Join-Path $repo 'deploy-retry-aeo.log'

function Log($message) {
  "$(Get-Date -Format o) $message" | Out-File -FilePath $log -Append -Encoding utf8
}

Log 'retry start'
Set-Location $repo

$npxNode = 'C:\Users\Apple\AppData\Local\npm-cache\_npx\899bf9cc10daad37\node_modules\node\bin\node.exe'
if (-not (Test-Path $npxNode)) { Log 'node for alchemy not found'; exit 1 }

$tokenFile = Join-Path $env:USERPROFILE '.wrangler\config\default.toml'
if (-not (Test-Path $tokenFile)) { Log 'wrangler config not found'; exit 1 }
$token = [regex]::Match((Get-Content $tokenFile -Raw), 'oauth_token\s*=\s*"([^"]+)"').Groups[1].Value

$env:CLOUDFLARE_API_TOKEN = $token
$env:CLOUDFLARE_ACCOUNT_ID = '95db3f36ec1c4fbfba89c2c6704d9104'
$env:CI = '1'
$env:PATH = (Split-Path $npxNode) + ';' + $env:PATH

$output = & $npxNode node_modules/alchemy/bin/cli.js deploy deploy/alchemy/alchemy.run.ts --env-file .env.selfhost --stage selfhost --yes 2>&1 | Out-String
Add-Content -Path $log -Value $output -Encoding utf8

if ($output -match 'TooManyRequests' -or $LASTEXITCODE -ne 0) {
  Log "DEPLOY FAILED (exit $LASTEXITCODE)"
  exit 1
}

Log 'DEPLOY OK, verifying surfaces'

try {
  $html = (Invoke-WebRequest -UseBasicParsing 'https://seo.getajira.online/support' -TimeoutSec 30).Content
  Log ("support branded: " + ($html -match 'RankLens'))
} catch {
  Log ("support check failed: " + $_.Exception.Message)
}

$envFile = Get-Content (Join-Path $repo '.env.selfhost') -Raw
$secret = [regex]::Match($envFile, '(?m)^AI_EXPORT_SECRET=(.+)$').Groups[1].Value.Trim()
if ($secret) {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Headers @{ Authorization = "Bearer $secret" } -Uri 'https://seo.getajira.online/api/ai-visibility/export?projectId=de35666f-b73f-404c-b06c-11d2d35f075d' -TimeoutSec 30
    Log ("ai export status: " + [int]$response.StatusCode)
  } catch {
    Log ("ai export check failed: " + $_.Exception.Message)
  }
} else {
  Log 'AI_EXPORT_SECRET missing from .env.selfhost'
}

Log 'retry finished'
