<div align="center">

# DeepSeek Harness Desktop

**Unofficial community desktop wrapper for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)**

An easy-to-install, ready-to-run DeepSeek Harness desktop edition for Windows.
No Node.js, npm, or any environment setup required — the official runtime is
bundled inside.

[中文说明](README.md) · [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) · [Releases](../../releases)

</div>

> ⚠️ **Disclaimer** — This is an independent community project. It is not
> affiliated with, endorsed by, or sponsored by DeepSeek. The DeepSeek Harness
> runtime is redistributed unmodified under its MIT license; see
> [NOTICE](NOTICE) and [LICENSE](LICENSE).

## Download & use

This release bundles DeepSeek Harness `0.1.0-rc.6`; the app version follows the
Releases page.

1. Go to [Releases](../../releases) and download the latest build:
   **`DeepSeek.Harness.Desktop.Setup.0.1.1.exe`** (NSIS installer) and follow
   the wizard — it adds a Start Menu shortcut and a desktop icon.
2. Windows may show a SmartScreen warning because the binaries are not code
   signed. Click **More info → Run anyway**.
3. Launch it from the Start Menu or the desktop; the window opens
   automatically once the harness is up.

That's it. Close the window and the whole process tree shuts down — no
background services are left behind.

## Notes

- The app writes tens of thousands of files, so installing under real-time
  protection can take a while (possibly up to tens of minutes) — that is
  normal; wait it out instead of killing the process.
- **Fast install**: whitelist the **destination folder** you install into
  (the directory you pick in the wizard) in your security software, or
  temporarily turn off real-time protection until the install finishes.
- **Fast app startup**: whitelist the **install directory** (the folder where
  the app lives) in your security software, or temporarily turn off
  real-time protection before launching.

## What it does

1. **Single-instance lock** — a second launch focuses the existing window.
2. **Port negotiation** — the official default `127.0.0.1:3080` is used when
   free, otherwise the next free port is picked automatically.
3. **Bundled runtime** — the pinned `@deepseek-ai/dsh` package runs through
   Electron's built-in Node (`ELECTRON_RUN_AS_NODE`), so users need nothing
   pre-installed.
4. **Health check** — the shell polls the local server and opens the window
   only when the harness is actually up.
5. **Failure screen** — if the server crashes or cannot start, you get the
   error, the live log tail, a retry button, and a shortcut to the log file.
6. **Clean shutdown** — quitting kills the whole dsh process tree (Windows
   `taskkill /T`), leaving no orphan servers behind.

```
┌─────────────────── DeepSeek Harness Desktop window ──────────────────────┐
│                                                                           │
│   DeepSeek Harness web UI   ←  http://127.0.0.1:<port>/                   │
│                                                                           │
└───────────────────────────────────────────────────────────────────────────┘
        ▲ loadURL                        ▲ health check
        │                                │
┌───────┴──────────────┐      ┌──────────┴────────────────────────────────┐
│  Electron main proc. │ spawn│  dsh web (bundled @deepseek-ai/dsh,        │
│  - lifecycle         ├─────▶│  ELECTRON_RUN_AS_NODE, stdio → log file)   │
│  - port pick         │      │  workspace root = $HOME by default         │
└──────────────────────┘      └────────────────────────────────────────────┘
```

## Configuration

| Variable | Effect |
|---|---|
| `DSH_DECK_WORKSPACE` | Directory used as dsh's workspace root (default: your home directory). Must exist. |
| `DSH_HOME` | Passed through to dsh untouched; set it to isolate or share config with a CLI install. |

Logs live under `%APPDATA%/DeepSeek Harness Desktop/logs/deepseek-harness-desktop.log`.

## FAQ

**Do I need an API key?**
Same as upstream: configure your model provider in the UI after it opens. The
shell never touches or stores any key.

**Why is the first launch slow?**
The first launch loads many small runtime files; with real-time protection
scanning each one it can take a while — see the Notes section above.

**How do updates track the official harness?**
The harness ships as a pinned dependency; when upstream releases, a matching
desktop release is published here — just re-download from Releases.

## Related projects

- [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) — the official harness

## License

The wrapper's own code is [MIT](LICENSE). The bundled DeepSeek Harness runtime
is redistributed unmodified under its MIT license; see [NOTICE](NOTICE).

<div align="center">

⭐ ⭐ ⭐

**If it has been helpful to you, please leave a Star.**

</div>
