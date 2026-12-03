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

## Install in Brave (or Chrome)

1. Unzip the folder somewhere permanent.
2. Open `brave://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `kimai-enhancement-suite` folder.
4. In Kimai, open *Time Tracking → Daily hours*.

To update after changing files, click the reload icon on the extension card.
