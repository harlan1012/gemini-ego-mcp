$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$version=(Get-Content package.json -Raw | ConvertFrom-Json).version
if (!(Select-String -SimpleMatch ('version: "'+$version+'"') -Path src/index.ts)) {throw 'version mismatch'}
$stage=Join-Path (Get-Location) ('release/build-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path "$stage/dist" -Force | Out-Null
$zip=Join-Path (Get-Location) "release/gemini-ego-mcp-v$version.tar.gz"
pnpm.cmd exec tsc --outDir "$stage/compiled"
if ($LASTEXITCODE) {throw 'compile failed'}
Copy-Item "$stage/compiled/src" "$stage/dist" -Recurse
Copy-Item package.json,pnpm-lock.yaml,NOTICE,LICENSE,config,web,README.md,cli.mjs,manage.mjs,gemini-ego.cmd $stage -Recurse
Push-Location $stage
try {
  pnpm.cmd install --prod --ignore-scripts --frozen-lockfile --node-linker=hoisted --prefer-offline
  if ($LASTEXITCODE) {throw 'dependency install failed'}
  foreach ($p in @('node_modules/.modules.yaml','node_modules/.pnpm-workspace-state-v1.json')) {
    if(Test-Path $p){Remove-Item -LiteralPath $p}
  }
  if(Get-ChildItem node_modules -Recurse -Force -Attributes ReparsePoint){throw 'non-portable tree'}
  tar.exe -czf $zip dist node_modules package.json NOTICE LICENSE config web README.md cli.mjs manage.mjs gemini-ego.cmd
  if ($LASTEXITCODE) {throw 'zip failed'}
  $hash=(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()
  "$hash  $(Split-Path $zip -Leaf)" | Set-Content -Encoding ascii "$zip.sha256"
  Write-Output "$zip $hash"
} finally {Pop-Location}
