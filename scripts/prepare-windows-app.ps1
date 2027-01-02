# Assemble a portable x64 Windows Electron app using the exact official pinned distribution.
param([Parameter(Mandatory=$true)][string]$Output)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Output = [IO.Path]::GetFullPath($Output)
if (Test-Path $Output) { throw 'Choose a new output directory; existing data will not be overwritten.' }
if (!(Test-Path (Join-Path $Root 'dist/index.html'))) { throw 'Run npm run build first.' }
$ElectronVersion = 'v45.8.2'
$Expected = '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'
New-Item -ItemType Directory -Path $Output | Out-Null
$Zip = Join-Path $Output 'electron-download.zip'
$Stage = Join-Path $Output 'U1 AI'
Invoke-WebRequest -Uri "https://github.com/electron/electron/releases/download/$ElectronVersion/electron-$ElectronVersion-win32-x64.zip" -OutFile $Zip
if ((Get-FileHash -Path $Zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $Expected) { throw 'Electron distribution hash mismatch.' }
Expand-Archive -LiteralPath $Zip -DestinationPath $Stage
Remove-Item -LiteralPath $Zip
Rename-Item -LiteralPath (Join-Path $Stage 'electron.exe') -NewName 'U1 AI.exe'
$Payload = Join-Path $Stage 'resources/app'
New-Item -ItemType Directory -Path $Payload | Out-Null
$DefaultApp = Join-Path $Stage 'resources/default_app.asar'
if (Test-Path $DefaultApp) { Remove-Item -LiteralPath $DefaultApp }
foreach($Item in @('electron','u1.mjs','dist','dist-server','package.json','package-lock.json')) {
 Copy-Item -LiteralPath (Join-Path $Root $Item) -Destination $Payload -Recurse
}
Push-Location $Payload
try {
 npm ci --omit=dev --ignore-scripts --no-audit --no-fund
 if ($LASTEXITCODE -ne 0) { throw 'Production runtime installation failed.' }
 node -e "const fs=require('node:fs');const p=require('./package.json');p.name='u1-ai';p.productName='U1 AI';p.main='electron/main.cjs';fs.writeFileSync('package.json',JSON.stringify(p,null,2));"
 if ($LASTEXITCODE -ne 0) { throw 'Packaging metadata failed.' }
} finally { Pop-Location }
python (Join-Path $Root 'build-brand-assets.py') --app (Join-Path $Payload 'electron/u1-window.png')
if ($LASTEXITCODE -ne 0) { throw 'Window icon generation failed.' }
$Commit = git -C $Root rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw 'Source commit unavailable.' }
@{buildId=[string][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();updatedAt=[DateTimeOffset]::UtcNow.ToString('o');kind='windows-ci';sourceCommit=$Commit;sourceDirty=$false} | ConvertTo-Json | Set-Content -Encoding utf8NoBOM (Join-Path $Payload 'build-stamp.json')
@'
U1 AI Windows x64 portable development build
Extract all files together and open U1 AI.exe.
The app stores its profile in your Windows roaming AppData folder.
Local model generation requires a compatible engine such as Ollama, installed separately.
This build is unsigned and is not a store release. Do not disable Windows security.
The assistant's terminal and command execution are intentionally disabled until a verified Windows sandbox exists.
'@ | Set-Content -Encoding utf8 (Join-Path $Stage 'WINDOWS-README.txt')
Compress-Archive -Path $Stage -DestinationPath (Join-Path $Output 'U1-AI-windows-x64.zip')
(Get-FileHash -Path (Join-Path $Output 'U1-AI-windows-x64.zip') -Algorithm SHA256).Hash.ToLowerInvariant() | Set-Content (Join-Path $Output 'U1-AI-windows-x64.zip.sha256')
