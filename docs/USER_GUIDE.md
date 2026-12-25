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

**Tick off countries.** Setup also shows every country's flag: tap the ones you have been to. The same screen is under **Countries**, any time.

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

### Districts

Open Layers and tick **Show districts**, or press D, then zoom in. Districts with a place you have visited are shaded.
Click one to see its name and how many districts of that state you have been to. Data covers 164 countries; a few,
Japan and Spain among them, are missing because of their licence.

### Typical weather

Each place card shows average day and night temperatures and rain by month (1981 to 2010; recent years are often
warmer). The shaded months are usually mild and fairly dry. **Use these as my best months** copies them to your own.

## Trips

Create a trip, add stops (search a city or one of your places), drag to
reorder, and choose how you travel between stops. Atlas draws flights as
great-circle arcs and estimates distance and time. When you are back, **Complete
trip** logs a visit for every stop in one step, and `Ctrl Z` takes it back.
From **Places → Wishlist**, tick places and **Add to trip** to start planning.

### Planning tools

Open a trip and scroll below its stops:

- **On your wishlist nearby** lists wishlist places within 150 km of a stop.
- **Time zones** shows how far the clock moves between stops.
- **Packing list**: add a template (city, beach, trek, winter, work), then tick things off.
  Clothes scale with the length of the trip.
- **Budget**: choose a main currency, add expenses in any currency, and type the
  exchange rate once per currency. Atlas never fetches rates.
- **Export itinerary**: a page you can print or save as PDF from any browser, or a
  calendar file for Google, Apple or Outlook.

Mark a place's **Best months** on its card and Atlas warns when a trip misses them.

**Planning help.** Below the stops, Atlas shows the best months for all of them together, and offers a shorter order if there is one (only while no stop has a date). Once the trip or a stop has a date, each stop shows its usual weather for that month.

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

**Plan the days** splits a track into day stages using Naismith's rule and points out
nights where the sleeping height climbs fast. **Compare with another trek** puts two
profiles on one chart.

## 3D terrain

A coarse world terrain is built in. For detailed mountains, download a pack
(`pack-himalaya.pmtiles`, `pack-alps.pmtiles`, `pack-western-ghats.pmtiles`)
from the Releases page and install it in **Settings → Terrain packs**. Press `T`
for 3D; right-drag or `Ctrl`-drag to tilt and turn.

Tick **Contour lines** in the 3D panel and zoom in over an installed pack. They are for
orientation, not navigation: the terrain data is coarse.

## Stats and badges

**Stats** shows the share of the world's countries you have visited (against
193 UN members, 195 including observers, or all 239), continents, regions per
country, share of land, distance, days away and more. Each figure has an **i**
button explaining how it is worked out.

**Badges** unlock from your data. They use the date of the trip or visit that
earned them, and they disappear if you delete that data.

## Insights

Places you were on this day in earlier years, a review of any year, goals for the year
with your pace, the countries closest to complete, and the people you travel with.
Click a companion to see only the visits you shared on the map.

## Hologram and when to go

Open **Hologram** in the menu. Drag to turn the globe, scroll or pinch to come closer, click a country to raise it. With the keyboard: arrows turn, + and - zoom, Esc lets go of a country.

- **When to go** colours the world for a month: bright green is usually mild and dry. The list shows good places for that month, your wishlist first. Click one to fly there. The play button runs through the year.
- **My travels** shows your places as beams (taller for more visits, orange for wishes) and your trips as arcs.
- **Temperature**, **Rain and snow**, and **Day and night now** colour the globe accordingly.

The weather is an average of 1981-2010. Check safety, festivals and opening times yourself.

The camera button saves the view as a 4K picture. The pyramid button makes a real floating picture: lay a phone or tablet flat, stand a small clear plastic pyramid (sold as "hologram pyramid", or cut from a CD case) on its tip in the middle of the screen, and look at it from the side in a dark room.

## Games

Open **Games** in the menu. Choose where (the world, a continent or India), how hard, a time limit if you like, and a flat map or the globe.

- **Photo guess:** look at the photo, then click the small map where you think it was taken. Scroll to zoom into the photo. The closer your pin, the more of the 5,000 points you get.
- **Pin the city, Find it on the map, Mystery country:** answer on the map. Mystery country gives one clue at a time; fewer clues, more points.
- **Flags, Capitals, Outlines:** ten questions, answered by clicking or with keys 1 to 4.
- **Name them all:** type every country (or Indian state) you can think of.
- **Daily challenge:** five places, the same for everyone that day. Only your first try counts, and playing every day builds a streak.

Your best results are kept with the rest of your data and are part of backups. Games never change your visited places.

**Take me somewhere** (the dice on the map, or R) opens a random sight. Photos of a country's sights are on its card; the heart puts a sight on your wishlist.

## Create

- **Travel poster**: the world or one country, in any theme, saved as an image
  (about 5,000 pixels on the long side) or as SVG for a print shop.
- **Replay video**: records your travels playing back on the map, about 30 seconds.

## Photos and location history

In Settings → Import:

- **Photos** reads the place and time stored in JPEG pictures and suggests visits. Only a
  small preview is kept. You can also add photos on any place card.
- **Google location history** reads `Timeline.json` exported from Google Maps on your
  phone, or files from an older Takeout archive. Stops near home and short stops are
  left out, and you choose which visits to add.

## Import and export

- **CSV import** (Settings): one row per visit. Atlas matches the columns,
  shows problems and duplicates before importing, and the whole import can be
  undone. Download the template to see the format.
- **Atlas file**: import your own export, or a friend's. Places, visits and trips you
  already have are matched, not duplicated.
- **Export**: everything as JSON (including GPX files and photo previews; not your backup passphrase), places as GeoJSON, places and visits as CSV,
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

## Fonts

**Settings → Look → Font** has fourteen typefaces. "The house style" uses a different one for headings, text and the hologram.

## Accessibility

Atlas works with the keyboard alone, follows your system's reduced-motion
setting, has a High contrast theme and a colour-blind-safe option, and a text
size slider in Settings.

## The web version

**https://savir18.github.io/ATLAS/** is the same app in a browser, on a computer or a phone. What you add stays in
that one browser and is not sent anywhere; clearing the site's data deletes it, so save a copy (**Settings → This device**) if you want to
keep it. The export file opens in the desktop app. Contour lines, extra terrain packs and automatic backups need the
desktop app.

After the first visit it also opens without a connection, with the parts of the map and the photos you have already seen. To use it like an app, put it on the home screen: **Settings → This device** says how. On an iPhone or iPad this also protects your data, because Safari can delete what a site has stored when you have not visited it for about a week. There the home-screen version starts empty: save a copy in Safari first and open it in the new one.

A link ending in `#games` (https://savir18.github.io/ATLAS/#games) opens the games straight away; `#hologram` opens the hologram.

Each build of `main` publishes the page again. `Atlas-web.zip` on the release is the same thing to run yourself.
