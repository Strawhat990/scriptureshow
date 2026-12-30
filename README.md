# ScriptureShow

Clean-room **Electron + React + TypeScript** scripture presentation app inspired by the **BibleShow 5.4** workflow, built with:

- **Classic Sky-Blue Aero 4-column UI** (`Reference`, `Browser` with inline Chapters/Verses jump grids & red `▶` Show Live buttons, `Control`, `Monitor`, `Options` [`Themes`, `Configure`, `Preferences`, `Bibles`, `AutoPlay`, `Voice`], `Program`, `Search`, `History`) + **Night Mode**, **English + Tamil UI**, and **BibleShow keyboard shortcuts** (`F1`–`F12`, `Esc`, `PgUp`/`PgDn`, `Ctrl+Wheel`, `F11` Voice PTT)
- **Starter Bibles bundled via `npm run fetch:data`**: **KJV 1769** (English) + **Tamil IRV** + **Noto Sans/Serif Tamil** fonts (SIL OFL)
- **BibleShow UTF-16 file importers/exporters**: `.thm`, `.prg`, `.vls`, `.pls` + **JSON / Zefania XML** + legacy **Jet/Access `.bib` / `.vdb`** via `mdb-reader`
- **4 Independent Display Outputs**: fullscreen secondary monitor, **NDI 6 BGRA straight-alpha key/fill** (via `.NET 8` `NdiBridge` sidecar, exact `1920×1080` DPI-compensated offscreen capture), live **`data1..4.xml` + `data1..4.png`** (vMix/OBS), and **built-in OBS/vMix Browser Source** (`http://127.0.0.1:45880/overlay/1..4`)
- **Companion NDI Video Monitor (`NdiMon`)** window
- **100% Offline Local English Voice-to-Verse GPU Worker** architected for **RTX 5080 (16 GB, `sm_120`, PyTorch `cu128`)** with 3.5 s manual-click override guard
- **Safe Auto-Updater (`electron-updater`)** powered by GitHub Releases + automated GitHub Actions CI & Windows Release workflows

## Development (Any PC)

```powershell
npm install
npm run fetch:data
npm test
npm run typecheck
npm run build
.\node_modules\electron\dist\electron.exe .
```

## Build NDI 6 Sidecar (requires .NET 8 SDK once)

```powershell
winget install --id=Microsoft.DotNet.SDK.8 -e
npm run build:ndi
```

## GitHub Setup & True Auto-Update

### 1. Repository configuration
Configured for `https://github.com/Strawhat990/scriptureshow` in `electron-builder.yml`:
```yaml
publish:
  - provider: github
    owner: Strawhat990
    repo: scriptureshow
    releaseType: release
```
Clone on another PC:
```powershell
git clone https://github.com/Strawhat990/scriptureshow.git
cd scriptureshow
npm install
npm run build
```

### 2. Publishing an update (from either PC)
```powershell
git pull
npm run release -- patch      # or: minor, major, 1.2.3
git push origin main --tags
```
GitHub Actions (`.github/workflows/release-windows.yml`) automatically:
- verifies the `v*` tag matches `package.json`,
- compiles `NdiBridge.exe` (.NET 8), runs tests + typecheck + build,
- publishes `ScriptureShow-Setup-<version>-x64.exe`, `.blockmap`, and `latest.yml` to **GitHub Releases**.

### 3. Updating your main PC
Open installed ScriptureShow → **Options → Preferences → Software Updates**:
- Enable **Check on startup** (and optionally **Auto-download**).
- Never restarts mid-service — when ready, click **`Restart & Install`** (cleanly stops `NdiBridge`, Voice worker, and OBS before updating; all data in `%APPDATA%\scripture-show\ScriptureShow\` stays intact).

## Deploy to RTX 5080 (32 GB RAM) PC

1. Install `ScriptureShow-Setup-<version>-x64.exe` from `release/` or GitHub Releases.
2. Open PowerShell in the installed `resources\voice-worker\` folder (or cloned repo `python\voice-worker\`):
   ```powershell
   .\setup_rtx5080.ps1
   ```
   (Installs official Vizrt-signed NDI 6 Runtime, .NET 8 Desktop Runtime, Python 3.12, PyTorch `cu128` for `sm_120`, and offline English Whisper models. Use `-OfflineBundle D:\models` for USB transfer or `-CleanDuplicateCache` to remove legacy Tamil model folders.)
3. Open ScriptureShow → **Options → Voice** → **Start GPU** → speak `"Matthew 5:11"`, `"matthre 5:11"`, or `"John 3:16"`.
