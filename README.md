# Enhancement Suite for Kimai

_An independent extension for [Kimai](https://www.kimai.org); not affiliated with or endorsed by Kimai or Kevin Papst. "Kimai" is a registered trademark of Kevin Papst._

Adds **Daily hours** to Kimai's *Time Tracking* menu on timetracking.mearra.io, right above
*Weekly hours*. It opens at `/en/quick_entry/?view=daily` (bookmarkable; `&date=YYYY-MM-DD`
opens a specific day). *Weekly hours* stays Kimai's original page.

The Daily view shows one day at a time:

- Day tabs Mon–Sun with daily totals and a week total; ← / → arrow keys change day, `t` opens "Track time"
- "Track time" dialog: searchable project (customer shown above) and activity, notes, duration
  (`1:30`, `1.5`, `90m`, `1h30`), recent project chips
- Leave duration empty on today to **start a timer**; running timers show a Stop button
- Edit / delete entries, "Start" again on any entry, "Copy previous day"
- "Weekly grid" opens the same week in Kimai's Weekly hours

Entries are saved through Kimai's own API with your logged-in session; nothing is sent anywhere else.
New entries are placed right after the day's last entry (or at 09:00 if the day is empty).

## Install in Chrome, Brave or Edge

1. Get the `kimai-enhancement-suite` folder by cloning the repo, or by downloading
   `kimai-enhancement-suite-vX.Y.Z.zip` from the
   [latest release](https://github.com/DavisAre/enhancement-suite-for-kimai/releases/latest) and
   **extracting it first** (double-click it on macOS, or right-click → *Extract All* on Windows).
   Browsers can't load an extension from a `.zip` archive: dragging or selecting the archive fails
   with "Could not unzip extension for install". Keep the extracted folder somewhere permanent;
   the browser loads the extension from that folder every time it starts.
2. Open the extensions page and turn on **Developer mode**:
   - Chrome: `chrome://extensions` (toggle top right)
   - Brave: `brave://extensions` (toggle top right)
   - Edge: `edge://extensions` (toggle in the left sidebar)
3. Click **Load unpacked** and select the extracted `kimai-enhancement-suite` folder itself, the one that
   contains `manifest.json` (not the `.zip`, and not a file inside the folder).

   More detail: Chrome's official guide to
   [loading an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
   (the same steps apply in Brave and Edge, only the extensions page address differs).
4. In Kimai, open *Time Tracking → Daily hours*.

To update after changing files, click the reload icon on the extension card.

## Releasing

Releases are built by GitHub Actions (`.github/workflows/release.yml`):

1. Bump `"version"` in `manifest.json` (e.g. `1.6.0`) and commit.
2. Tag and push: `git tag v1.6.0 && git push origin v1.6.0`

The workflow checks the tag matches `manifest.json`, builds `kimai-enhancement-suite-v1.6.0.zip`
(extracts to a ready-to-load `kimai-enhancement-suite/` folder) and publishes it as a GitHub Release
with notes generated from the commits since the previous release.
