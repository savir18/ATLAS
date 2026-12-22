# Atlas user guide

Atlas is a travel atlas that lives on your computer. It never connects to the
internet: no account, no sync, no tracking. Everything you enter is kept in one
file you can back up or move.

## Install

Download the installer for your system from the repository's **Releases** page.

- **Windows**: run `Atlas_x.y.z_x64-setup.exe`. Atlas is not code-signed, so
  Windows SmartScreen says "Windows protected your PC" the first time. Click
  **More info**, then **Run anyway**. This happens once.
- **macOS**: open the `.dmg` and drag Atlas to Applications. The first time,
  right-click Atlas and choose **Open**, then **Open** again, because the app is
  not notarised.
- **Linux**: run the `.AppImage` (make it executable first), or install the `.deb`.

The installer is about 650 MB because the world map, borders, 34,000 cities,
160,000 peaks and coarse world terrain all come with it.

## First run

Atlas asks where home is (for distances) and a few preferences. You can skip
this, and you can explore **sample data** first: it opens a separate demo file,
so your own data is never touched. Leave the demo from Settings.

## Adding places and visits

- **Search** with `Ctrl K` (`⌘K` on a Mac) or `/`: cities, regions, countries,
  your own places, or coordinates such as `12.97, 77.59`. Typos are fine.
- **Click the map** to open the region under the cursor, then **Add a place here**.
  Atlas snaps to the nearest town within 25 km; **Use the exact point** keeps
  your spot.
- **Log a visit** with an exact day, just a month, just a year, or no date at
  all. Add a rating, the people you travelled with and notes. A place can have
  any number of visits.
- **Wishlist** any place, with a priority.

Countries and states fill in by themselves. Visiting a town marks its state as
visited and its country as partly visited. If Atlas gets something wrong, open
the country or region and **Set status by hand**; **Reset to derived** undoes it.

Deleting moves things to the **Trash**, and `Ctrl Z` undoes most actions.

## Map modes

| Key | Mode | |
| --- | --- | --- |
| E | Explore | the everyday map |
| S | Status | strong colours with a legend |
| C | Scratch | a poster-style map: grey land, your countries filled in |
| H | Heat | regions by number of visits or days spent |
| G | Globe | toggle the 3D globe |
| T | 3D terrain | needs a terrain pack (see below) |
| P | Poster | hides every control; `Esc` brings them back |

**Layers** filters the map by status, year range and travel companion.

## Trips

Create a trip, add stops (search a city or one of your places), drag to
reorder, and choose how you travel between stops. Atlas draws flights as
great-circle arcs and estimates distance and time. When you are back, **Complete
trip** logs a visit for every stop in one step, and `Ctrl Z` takes it back.
From **Places → Wishlist**, tick places and **Add to trip** to start planning.

## Timeline and replay

**Timeline** lists every visit by year. **Play replay** animates your travels
on the map, with running totals. Visits with only a month or year are spread
across that period; undated visits are left out.

## Treks and peaks

**Treks → Import GPX** reads files from watches, phones and hiking apps. Atlas
removes GPS spikes, smooths the elevation, and works out distance, climb and
moving time. Hover the elevation chart to see the spot on the map, and the
other way round. Mark camps to get day-by-day stages. The original file is kept
and can be exported again.

**Peaks** has bundled lists (the 14 eight-thousanders, both Seven Summits lists,
US state high points, Indian state high points, country high points, Alpine
4000ers). Log ascents, see progress and the nearest peak you have not climbed.
On a trek, **Find peaks on this track** offers to log the summits you passed.
You can import your own list from CSV (`name,lat,lon,elevation_m`) or JSON.

## 3D terrain

A coarse world terrain is built in. For detailed mountains, download a pack
(`pack-himalaya.pmtiles`, `pack-alps.pmtiles`, `pack-western-ghats.pmtiles`)
from the Releases page and install it in **Settings → Terrain packs**. Press `T`
for 3D; right-drag or `Ctrl`-drag to tilt and turn.

## Stats and badges

**Stats** shows the share of the world's countries you have visited (against
193 UN members, 195 including observers, or all 239), continents, regions per
country, share of land, distance, days away and more. Each figure has an **i**
button explaining how it is worked out.

**Badges** unlock from your data. They use the date of the trip or visit that
earned them, and they disappear if you delete that data.

## Import and export

- **CSV import** (Settings): one row per visit. Atlas matches the columns,
  shows problems and duplicates before importing, and the whole import can be
  undone. Download the template to see the format.
- **Export**: everything as JSON, places as GeoJSON, places and visits as CSV,
  and treks as GPX.

## Backups and moving to another computer

Atlas backs up automatically every 7 days (keeping 10 copies) and before every
upgrade. **Back up now** and **Restore from a backup** are in Settings. Add a
passphrase to encrypt backups; without it, a backup cannot be opened.

All your data is in one file, `atlas.sqlite`, in Atlas's data folder (shown in
Settings → Your data):

- Windows: `%APPDATA%\app.atlas.travel\`
- macOS: `~/Library/Application Support/app.atlas.travel/`
- Linux: `~/.local/share/app.atlas.travel/`

To move to another computer: close Atlas, copy `atlas.sqlite` (and the `packs`
folder if you installed terrain packs) to the same place on the other computer,
then start Atlas there. A USB stick works, and so does a synced folder such as
Syncthing, as long as Atlas is only open on one computer at a time.

## Accessibility

Atlas works with the keyboard alone, follows your system's reduced-motion
setting, has a High contrast theme and a colour-blind-safe option, and a text
size slider in Settings.
