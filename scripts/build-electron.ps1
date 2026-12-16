$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $repoRoot

$downloads = Join-Path $HOME 'Downloads'
$electronZip = Get-ChildItem -LiteralPath $downloads -Filter 'electron-v*-win32-x64.zip' -File |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1

if (-not $electronZip) {
    throw "No electron-v*-win32-x64.zip was found in $downloads."
}

$vite = Join-Path $repoRoot 'node_modules\.bin\vite.cmd'
if (-not (Test-Path -LiteralPath $vite)) {
    throw 'Vite is not installed. Run pnpm install from the repository root first.'
}

Write-Host 'Building React frontend...'
& $vite build
if ($LASTEXITCODE -ne 0) {
    throw 'Vite frontend build failed.'
}

$outputDir = Join-Path $repoRoot 'desktop-output\SageSend-win32-x64'
$marker = Join-Path $outputDir '.sagesend-electron-build'
if (Test-Path -LiteralPath $outputDir) {
    if (-not (Test-Path -LiteralPath $marker)) {
        throw "Refusing to overwrite an existing non-generated directory: $outputDir"
    }
    Remove-Item -LiteralPath $outputDir -Recurse -Force
}

$tempDir = Join-Path $env:TEMP "sagesend-electron-build-$PID"
if (Test-Path -LiteralPath $tempDir) {
    Remove-Item -LiteralPath $tempDir -Recurse -Force
}
New-Item -ItemType Directory -Path $tempDir | Out-Null

try {
    $runtimeDir = Join-Path $tempDir 'runtime'
    Expand-Archive -LiteralPath $electronZip.FullName -DestinationPath $runtimeDir
    if (-not (Test-Path -LiteralPath (Join-Path $runtimeDir 'electron.exe'))) {
        throw "The ZIP does not contain electron.exe: $($electronZip.FullName)"
    }

    New-Item -ItemType Directory -Path (Split-Path -Parent $outputDir) -Force | Out-Null
    New-Item -ItemType Directory -Path $outputDir | Out-Null
    Set-Content -LiteralPath $marker -Value "Electron runtime: $($electronZip.Name)" -Encoding UTF8
    Get-ChildItem -LiteralPath $runtimeDir -Force |
        Copy-Item -Destination $outputDir -Recurse -Force

    $appDir = Join-Path $outputDir 'resources\app'
    New-Item -ItemType Directory -Path $appDir -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $appDir 'backend') -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $appDir 'node_modules') -Force | Out-Null

    Copy-Item -LiteralPath (Join-Path $repoRoot 'electron\main.cjs') -Destination $appDir
    Copy-Item -LiteralPath (Join-Path $repoRoot 'electron\preload.cjs') -Destination $appDir
    Copy-Item -LiteralPath (Join-Path $repoRoot 'electron\package.json') -Destination $appDir
    Copy-Item -LiteralPath (Join-Path $repoRoot 'dist') -Destination $appDir -Recurse
    Copy-Item -LiteralPath (Join-Path $repoRoot 'backend\openapi.json') -Destination (Join-Path $appDir 'backend')

    $backendBundle = Join-Path $appDir 'backend.cjs'
    & node (Join-Path $repoRoot 'scripts\bundle-electron-backend.mjs') $backendBundle
    if ($LASTEXITCODE -ne 0) {
        throw 'Bundling the Node transfer service failed.'
    }

    $swaggerDistFile = & node -e "const { createRequire } = require('node:module'); const ui = require.resolve('swagger-ui-express'); console.log(createRequire(ui).resolve('swagger-ui-dist'));"
    if ($LASTEXITCODE -ne 0 -or -not $swaggerDistFile) {
        throw 'Could not locate swagger-ui-dist, required by the local API docs.'
    }
    $swaggerDistDir = Split-Path -Parent $swaggerDistFile.Trim()
    Copy-Item -LiteralPath $swaggerDistDir -Destination (Join-Path $appDir 'node_modules\swagger-ui-dist') -Recurse

    Rename-Item -LiteralPath (Join-Path $outputDir 'electron.exe') -NewName 'SageSend.exe'

    Write-Host "Built SageSend desktop app at $outputDir"
}
finally {
    if (Test-Path -LiteralPath $tempDir) {
        $removed = $false
        for ($attempt = 0; $attempt -lt 4 -and -not $removed; $attempt++) {
            try {
                Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction Stop
                $removed = $true
            }
            catch {
                if ($attempt -lt 3) {
                    Start-Sleep -Seconds 2
                }
            }
        }

        if (-not $removed) {
            Write-Warning "Windows is still using temporary files at $tempDir; the built app is unaffected."
        }
    }
}
