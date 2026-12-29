<#
  ScriptureShow — Universal Voice Engine Setup (Any Windows PC)
  Auto-detects GPU hardware and installs the matching offline Tamil + English stack:
    - RTX 50xx Blackwell (sm_120)    -> PyTorch cu128 + rtx5080-best (<=70% GPU cap)
    - RTX 20xx/30xx/40xx & GTX 16xx  -> PyTorch cu128/cu124 + fast-dual or dev-4gb
    - No NVIDIA GPU (CPU only)       -> PyTorch CPU + whisper-small
  Supports:
    -DryRun                 Print detected plan without modifying disk
    -SkipModels             Install Python + PyTorch + deps only
    -IncludeConformer       Also pre-download optional IndicConformer 600M
    -IncludeIndicTranscribe Also pre-download bodhan-ai/indic-transcribe-core (free, gated HF login once)
    -IncludeRescueSlm       Also pre-download Qwen/Qwen3-1.7B rescue SLM (free, Apache 2.0)
    -CleanDuplicateCache    Remove redundant HF blobs/ cache duplicates after flat download
    -OfflineBundle <dir>    Copy wheels/models from an air-gapped USB bundle
    -Target <auto|rtx5080|cuda|cpu>
  Emits JSON progress lines: {"step":"...","pct":0..100,"msg":"..."}
#>
param(
  [string]$OfflineBundle = "",
  [string]$Target = "auto",
  [switch]$SkipModels,
  [switch]$IncludeConformer,
  [switch]$IncludeIndicTranscribe,
  [switch]$IncludeRescueSlm,
  [switch]$CleanDuplicateCache,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$WorkerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvDir = Join-Path $env:LOCALAPPDATA "ScriptureShow\voice-venv"
$ModelsDir = Join-Path $env:LOCALAPPDATA "ScriptureShow\models"

function Emit-Progress([string]$step, [int]$pct, [string]$msg) {
  $obj = [ordered]@{ step = $step; pct = $pct; msg = $msg }
  Write-Output ($obj | ConvertTo-Json -Compress)
}

Emit-Progress "detect" 2 "Detecting GPU and system resources..."

# 1. Check free disk space on %LOCALAPPDATA% drive
$driveLetter = (Split-Path -Qualifier $env:LOCALAPPDATA).TrimEnd(':')
$freeGb = 0
try {
  $drv = Get-PSDrive -Name $driveLetter -ErrorAction Stop
  $freeGb = [math]::Round($drv.Free / 1GB, 1)
} catch {}

# 2. Detect NVIDIA GPU safely (never crash on CPU-only PCs)
$gpuName = "CPU"
$vramMb = 0
$ccNum = 0.0
$driverVer = ""
$smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
if ($smi) {
  try {
    $line = (& nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv,noheader 2>$null | Select-Object -First 1)
    if ($line) {
      $parts = $line.Split(',') | ForEach-Object { $_.Trim() }
      if ($parts.Count -ge 4) {
        $gpuName = $parts[0]
        $vramMb = [int](($parts[1] -replace '[^\d]', ''))
        $driverVer = $parts[2]
        [double]::TryParse($parts[3], [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$ccNum) | Out-Null
      }
    }
  } catch {}
}

# 3. Select PyTorch backend + model tier
$torchMode = "cpu"
$torchIndex = "https://download.pytorch.org/whl/cpu"
$modelTier = "cpu"
$minDiskGb = 4

if ($Target -eq "cpu" -or ($Target -eq "auto" -and $vramMb -eq 0)) {
  $torchMode = "cpu"
  $torchIndex = "https://download.pytorch.org/whl/cpu"
  $modelTier = "cpu"
  $minDiskGb = 4
} elseif ($Target -eq "rtx5080" -or $ccNum -ge 12.0) {
  $torchMode = "cu128"
  $torchIndex = "https://download.pytorch.org/whl/cu128"
  $modelTier = "ultra-rtx5080"
  $minDiskGb = 12
} else {
  # GTX 16xx / RTX 20xx-40xx
  $drvMajor = 0
  if ($driverVer -match '^(\d+)') { $drvMajor = [int]$matches[1] }
  if ($drvMajor -ge 570 -or $drvMajor -eq 0) {
    $torchMode = "cu128"
    $torchIndex = "https://download.pytorch.org/whl/cu128"
  } else {
    $torchMode = "cu124"
    $torchIndex = "https://download.pytorch.org/whl/cu124"
  }
  if ($vramMb -ge 12000) { $modelTier = "ultra-rtx5080"; $minDiskGb = 12 }
  elseif ($vramMb -ge 7000) { $modelTier = "fast-dual"; $minDiskGb = 9 }
  else { $modelTier = "dev-4gb"; $minDiskGb = 5 }
}

Emit-Progress "plan" 8 "Hardware: $gpuName ($vramMb MB, cc=$ccNum) -> $torchMode / $modelTier (Free disk: ${freeGb} GB)"

if ($DryRun) {
  $plan = [ordered]@{
    dryRun = $true
    gpuName = $gpuName
    vramMb = $vramMb
    computeCap = $ccNum
    driver = $driverVer
    torchMode = $torchMode
    torchIndex = $torchIndex
    modelTier = $modelTier
    venvDir = $VenvDir
    modelsDir = $ModelsDir
    freeDiskGb = $freeGb
    minDiskGb = $minDiskGb
    offlineBundle = $OfflineBundle
  }
  Write-Output ($plan | ConvertTo-Json -Compress)
  exit 0
}

if ($freeGb -gt 0 -and $freeGb -lt $minDiskGb) {
  throw "Not enough free disk space on ${driveLetter}: (${freeGb} GB free, need at least ${minDiskGb} GB for $modelTier)."
}

# 4. Locate or install Python 3.12 (accepts existing 3.11/3.12 venv cleanly)
$existingPy = Join-Path $VenvDir "Scripts\python.exe"
if (-not (Test-Path $existingPy)) {
  Emit-Progress "python" 15 "Checking Python 3.12..."
  $pyCmd = $null
  $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
  if ($pyLauncher) {
    try { if ((& py -3.12 --version 2>&1) -match "3\.12") { $pyCmd = @("py", "-3.12") } } catch {}
    if (-not $pyCmd) {
      try { if ((& py -3.11 --version 2>&1) -match "3\.11") { $pyCmd = @("py", "-3.11") } } catch {}
    }
  }
  if (-not $pyCmd) {
    $sysPy = Get-Command python -ErrorAction SilentlyContinue
    if ($sysPy) {
      try { if ((& python --version 2>&1) -match "3\.(11|12)") { $pyCmd = @("python") } } catch {}
    }
  }
  if (-not $pyCmd) {
    $wg = Get-Command winget -ErrorAction SilentlyContinue
    if (-not $wg) { throw "Python 3.12 not found and winget unavailable. Install Python 3.12 from https://www.python.org/downloads/." }
    Emit-Progress "python" 20 "Installing Python 3.12 via winget..."
    & winget install --id=Python.Python.3.12 -e --accept-package-agreements --accept-source-agreements
    $pyCmd = @("py", "-3.12")
  }
  Emit-Progress "venv" 28 "Creating dedicated voice venv..."
  New-Item -ItemType Directory -Force (Split-Path -Parent $VenvDir) | Out-Null
  if ($pyCmd.Count -eq 2) { & $pyCmd[0] $pyCmd[1] -m venv $VenvDir } else { & $pyCmd[0] -m venv $VenvDir }
} else {
  Emit-Progress "venv" 28 "Reusing existing voice venv at $VenvDir"
}

$Py = Join-Path $VenvDir "Scripts\python.exe"
if (-not (Test-Path $Py)) { throw "Failed to create Python venv at $VenvDir" }

# 5. Install PyTorch (offline wheel folder if provided)
Emit-Progress "torch" 35 "Installing PyTorch ($torchMode)..."
$offlineWheels = if ($OfflineBundle) { Join-Path $OfflineBundle "wheels" } else { "" }
& $Py -m pip install --upgrade pip --quiet
if ($offlineWheels -and (Test-Path $offlineWheels)) {
  & $Py -m pip install --no-index --find-links $offlineWheels torch torchvision torchaudio
} else {
  & $Py -m pip install torch torchvision torchaudio --index-url $torchIndex
}

if ($Target -eq "rtx5080" -or $ccNum -ge 12.0) {
  Emit-Progress "torch-verify" 55 "Verifying Blackwell sm_120 CUDA support..."
  & $Py -c "import torch; archs = torch.cuda.get_arch_list(); assert not torch.cuda.is_available() or 'sm_120' in archs, f'sm_120 missing: {archs}'; print('CUDA OK:', torch.cuda.is_available(), torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU')"
}

# 6. Install voice-worker Python packages
Emit-Progress "deps" 62 "Installing voice worker packages..."
$reqPath = Join-Path $WorkerDir "requirements.txt"
if ($offlineWheels -and (Test-Path $offlineWheels)) {
  & $Py -m pip install --no-index --find-links $offlineWheels -r $reqPath
} else {
  & $Py -m pip install -r $reqPath
}

# 7. Download or import offline models into flat folders (<MODELS_DIR>/<org>__<repo>)
New-Item -ItemType Directory -Force $ModelsDir | Out-Null
$offlineModels = if ($OfflineBundle) { Join-Path $OfflineBundle "models" } else { "" }

if ($offlineModels -and (Test-Path $offlineModels)) {
  Emit-Progress "models" 78 "Copying offline models from USB bundle..."
  Copy-Item -Path (Join-Path $offlineModels "*") -Destination $ModelsDir -Recurse -Force
} elseif (-not $SkipModels) {
  Emit-Progress "models" 75 "Downloading offline speech models ($modelTier)..."
  $env:SCRIPTURESHOW_MODELS_DIR = $ModelsDir
  $env:SCRIPTURESHOW_TIER = $modelTier
  $env:SCRIPTURESHOW_INCLUDE_CONFORMER = if ($IncludeConformer) { "1" } else { "0" }
  $env:SCRIPTURESHOW_INCLUDE_INDIC = if ($IncludeIndicTranscribe -or $modelTier -eq "ultra-rtx5080") { "1" } else { "0" }
  $env:SCRIPTURESHOW_INCLUDE_SLM = if ($IncludeRescueSlm -or $modelTier -eq "ultra-rtx5080") { "1" } else { "0" }
  $dlCode = @'
import os
from huggingface_hub import snapshot_download

models_dir = os.environ["SCRIPTURESHOW_MODELS_DIR"]
tier = os.environ["SCRIPTURESHOW_TIER"]
inc_conf = os.environ.get("SCRIPTURESHOW_INCLUDE_CONFORMER") == "1"
inc_indic = os.environ.get("SCRIPTURESHOW_INCLUDE_INDIC") == "1"
inc_slm = os.environ.get("SCRIPTURESHOW_INCLUDE_SLM") == "1"

repos = []
if tier == "ultra-rtx5080":
    repos = ["openai/whisper-large-v3-turbo", "lemuralabs/tamil-asr-qwen3"]
    if inc_indic:
        repos.append("bodhan-ai/indic-transcribe-core")
    if inc_slm:
        repos.append("Qwen/Qwen3-1.7B")
    if inc_conf:
        repos.append("ai4bharat/indic-conformer-600m-multilingual")
elif tier == "fast-dual":
    repos = ["openai/whisper-large-v3-turbo", "ai4bharat/indic-conformer-600m-multilingual"]
else:
    repos = ["openai/whisper-small"]

for repo in repos:
    local = os.path.join(models_dir, repo.replace("/", "__"))
    print(f"Checking/downloading {repo} -> {local}", flush=True)
    try:
        snapshot_download(repo_id=repo, local_dir=local)
    except Exception as e:
        if "401" in str(e) or "403" in str(e) or "gated" in str(e).lower():
            print(f"[SKIPPED gated] {repo}: accept free license at https://huggingface.co/{repo} and run 'huggingface-cli login'.", flush=True)
        else:
            print(f"[WARN] {repo}: {e}", flush=True)
print("Models ready.", flush=True)
'@
  $dlCode | & $Py -
}

if ($CleanDuplicateCache) {
  Emit-Progress "cleanup" 96 "Removing duplicate Hugging Face cache blobs..."
  foreach ($dup in @("blobs", "models--lemuralabs--tamil-asr-qwen3", "models--openai--whisper-large-v3-turbo", "models--ai4bharat--indic-conformer-600m-multilingual", ".locks")) {
    $dp = Join-Path $ModelsDir $dup
    if (Test-Path $dp) {
      Remove-Item -Path $dp -Recurse -Force -ErrorAction SilentlyContinue
      Write-Output "Removed duplicate cache: $dup"
    }
  }
}

Emit-Progress "done" 100 "Voice setup complete ($gpuName / $modelTier)."
