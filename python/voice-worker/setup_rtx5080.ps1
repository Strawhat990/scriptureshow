<#
  ScriptureShow — One-Click Setup for RTX 5080 (32 GB RAM, Blackwell sm_120)
  Installs:
    1. Official NDI 6 Runtime (direct Vizrt AG download + Authenticode check) if missing
    2. .NET 8 Runtime (for NdiBridge.exe) if missing
    3. Dedicated Python 3.12 virtual environment
    4. PyTorch cu128 (native Blackwell sm_120 kernels) + verifies arch list
    5. Voice worker requirements (transformers, silero-vad, websockets, etc.)
    6. Pre-downloads offline Tamil + English models (or copies from -OfflineBundle USB folder)
#>
param(
  [string]$OfflineBundle = "",
  [switch]$SkipModels,
  [switch]$IncludeConformer
)

$ErrorActionPreference = "Stop"
$WorkerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvDir = Join-Path $env:LOCALAPPDATA "ScriptureShow\voice-venv"
$ModelsDir = Join-Path $env:LOCALAPPDATA "ScriptureShow\models"

Write-Host "=== ScriptureShow RTX 5080 Setup ===" -ForegroundColor Cyan

# 1. Check GPU driver
nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv,noheader

# 2. Install NDI 6 Runtime if absent (direct official Vizrt/NDI download with signature check)
if (-not (Test-Path "C:\Program Files\NDI\NDI 6 Runtime\v6\Processing.NDI.Lib.x64.dll") -and -not $env:NDI_RUNTIME_DIR_V6) {
  Write-Host "Downloading official NDI 6 Runtime..." -ForegroundColor Yellow
  $ndiSetup = Join-Path $env:TEMP "NDI 6 Runtime.exe"
  Invoke-WebRequest -Uri "https://downloads.ndi.tv/SDK/NDI_SDK/NDI%206%20Runtime.exe" -OutFile $ndiSetup
  $sig = Get-AuthenticodeSignature $ndiSetup
  if ($sig.Status -ne "Valid") { throw "NDI 6 Runtime signature invalid: $($sig.Status)" }
  Write-Host "Verified signature: $($sig.SignerCertificate.Subject)" -ForegroundColor Green
  Start-Process -FilePath $ndiSetup -ArgumentList '/VERYSILENT','/NORESTART','/SUPPRESSMSGBOXES' -Wait
} else {
  Write-Host "NDI Runtime already installed." -ForegroundColor Green
}

# 2b. Ensure .NET 8 Runtime is present for NdiBridge.exe
$hasNet8 = $false
try {
  $runtimes = & dotnet --list-runtimes 2>$null
  if ($runtimes -match "Microsoft\.WindowsDesktop\.App 8\.") { $hasNet8 = $true }
} catch {}
if (-not $hasNet8) {
  Write-Host "Installing .NET 8 Desktop Runtime via winget..." -ForegroundColor Yellow
  winget install --id=Microsoft.DotNet.DesktopRuntime.8 -e --accept-package-agreements --accept-source-agreements
} else {
  Write-Host ".NET 8 Desktop Runtime already installed." -ForegroundColor Green
}

# 3. Locate / install Python 3.12
$py312 = (Get-Command py -ErrorAction SilentlyContinue)
if ($py312) {
  $has312 = (& py -3.12 --version 2>&1) -match "3\.12"
} else {
  $has312 = $false
}
if (-not $has312) {
  Write-Host "Installing Python 3.12 via winget..." -ForegroundColor Yellow
  winget install --id=Python.Python.3.12 -e --accept-package-agreements --accept-source-agreements
}

if (-not (Test-Path $VenvDir)) {
  py -3.12 -m venv $VenvDir
}
$Py = Join-Path $VenvDir "Scripts\python.exe"

# 4. Install PyTorch cu128 (Blackwell sm_120 native!)
Write-Host "Installing PyTorch cu128 (RTX 5080 Blackwell sm_120)..." -ForegroundColor Yellow
& $Py -m pip install --upgrade pip
& $Py -m pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128

# Verify sm_120 kernel support
& $Py -c "import torch; archs = torch.cuda.get_arch_list(); print('CUDA:', torch.cuda.is_available(), 'GPU:', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'None', 'Archs:', archs); assert 'sm_120' in archs or not torch.cuda.is_available(), 'sm_120 missing!'"

# 5. Install voice worker packages
& $Py -m pip install -r (Join-Path $WorkerDir "requirements.txt")

# 6. Pre-download or copy offline model cache
New-Item -ItemType Directory -Force -Path $ModelsDir | Out-Null
if ($OfflineBundle -and (Test-Path $OfflineBundle)) {
  Write-Host "Copying offline model bundle from $OfflineBundle..." -ForegroundColor Yellow
  Copy-Item -Recurse -Force (Join-Path $OfflineBundle "*") $ModelsDir
} elseif (-not $SkipModels) {
  $env:SCRIPTURESHOW_MODELS_DIR = $ModelsDir
  $models = @("openai/whisper-large-v3-turbo", "lemuralabs/tamil-asr-qwen3")
  if ($IncludeConformer) { $models += "ai4bharat/indic-conformer-600m-multilingual" }
  foreach ($m in $models) {
    Write-Host "Downloading $m to $ModelsDir..." -ForegroundColor Cyan
    & $Py -c "from huggingface_hub import snapshot_download; snapshot_download('$m', cache_dir=r'$ModelsDir')"
  }
}

Write-Host "=== RTX 5080 Setup Complete! ===" -ForegroundColor Green
Write-Host "Models cached in: $ModelsDir"
Write-Host "Launch ScriptureShow -> Voice panel -> Start GPU."
