<#
  ScriptureShow — RTX 5080 Wrapper (forwards to universal setup_voice.ps1)
#>
param(
  [string]$OfflineBundle = "",
  [switch]$SkipModels,
  [switch]$IncludeConformer,
  [switch]$DryRun
)
$WorkerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
& (Join-Path $WorkerDir "setup_voice.ps1") -Target "rtx5080" -OfflineBundle $OfflineBundle -SkipModels:$SkipModels -IncludeConformer:$IncludeConformer -DryRun:$DryRun
