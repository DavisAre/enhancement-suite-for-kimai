# Kimai Enhancement Suite

Adds a Daily view to *Weekly hours* (`/quick_entry`) on timetracking.mearra.io, shown by default.
An icon button in Kimai's top bar (next to the restart button) switches between the Daily view
and Kimai's original page; your choice is remembered.

The Daily view shows one day at a time:

- Day tabs Mon–Sun with daily totals and a week total; ← / → arrow keys change day, `t` opens "Track time"
- "Track time" dialog: searchable project (customer shown above) and activity, notes, duration
  (`1:30`, `1.5`, `90m`, `1h30`), recent project chips
- Leave duration empty on today to **start a timer**; running timers show a Stop button
- Edit / delete entries, "Start" again on any entry, "Copy previous day"
- Switching to the original view reloads the page if you changed something in the Daily view

Entries are saved through Kimai's own API with your logged-in session; nothing is sent anywhere else.
New entries are placed right after the day's last entry (or at 09:00 if the day is empty).

## Install in Brave (or Chrome)

1. Unzip the folder somewhere permanent.
2. Open `brave://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `kimai-enhancement-suite` folder.
4. Open https://timetracking.mearra.io/en/quick_entry/ — the Daily view is shown by default.

To update after changing files, click the reload icon on the extension card.
