<#
  ScriptureShow — RTX 5080 Wrapper (forwards to universal setup_voice.ps1)
#>
param(
  [string]$OfflineBundle = "",
  [switch]$SkipModels,
  [switch]$IncludeRescueSlm,
  [switch]$CleanDuplicateCache,
  [switch]$DryRun
)
$WorkerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
& (Join-Path $WorkerDir "setup_voice.ps1") -Target "rtx5080" -OfflineBundle $OfflineBundle -SkipModels:$SkipModels -IncludeRescueSlm:$IncludeRescueSlm -CleanDuplicateCache:$CleanDuplicateCache -DryRun:$DryRun
