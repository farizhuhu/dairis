# Reference Screens

These are the four screens of the canvas mock-up, exported as they stood when the build started. Phase 3 and Phase 6 build `apps/web` to match them for layout, copy and colour. Each file's script block also holds the scenario logic the API must reproduce; the scenario text itself now lives in `packages/scenarios/data/`.

| File | Screen |
| --- | --- |
| `Main.dc.html` | Login: Simulator or Live Production, Airis showcase panel |
| `Workspace.dc.html` | Agent Workbench: inbox, WhatsApp chat, Airis column, chat simulator, API bar |
| `Survey.dc.html` | Caira Survey Insights: mailbox, replies, survey-triggered evaluations, approval |
| `Quality.dc.html` | Quality and ROI: coverage, spend, business case, voice evaluation, calibration |

The files are Design Component pages: they need the canvas runtime to render, so read them as source. Images are referenced as `/_blob/<id>`; the matching files are in `apps/web/src/brand/logos/`:

| Blob Id | File |
| --- | --- |
| `f34d8651f67cdba894e1cfe54f130c9b` | `Daisy_Logo_Colour.png` |
| `8236dbaa8c44afe3d32698d3d0e71bc1` | `Daisy_Logo_Colour_Stroke_Matched.png` |
| `54f2b46e5bcd04ab40a6981ff37bb3ee` | `Airis_Logo_Colour.png` |
| `96be5bb0b260f67741525722d67b542f` | `Airis_Logo_White.png` |
| `ad0eaaab4d667816997803ec50f28f82` | `Daythree_Logo_Colour.png` |
| `59776b7f95de2ebb3d37ead3cca27b34` | `Daythree_Logo_White.png` |

The logo files were taken from the live Flow demo at daythree.ai/Daisy/Flow, not from the Daythree design system. Swap in the brand pack's official files when they are available.
