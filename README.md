# ChartStand

An iPad web app for song charts: master song list, band-situation tags, sets with archive,
transposing, Bluetooth page-turn pedal support, and import from text copied out of a web page.
All songs are stored on the iPad itself (no account, works offline).

## Files
- index.html, style.css, app.js: the app
- sw.js, manifest.webmanifest, icons/: offline support and home-screen icon

## Putting it on the iPad
The folder has to be served over HTTPS once (for example GitHub Pages). Then on the iPad:
1. Open the address in Safari.
2. Tap Share, then "Add to Home Screen".
3. Open ChartStand from the home screen. After the first open it works with no internet.

Note: songs saved in the home-screen app are separate from songs saved in a Safari tab,
so always use the home-screen icon. Use Settings > Download backup now and then.

## Chart format
Edit song shows chords on their own line over the lyrics, like the chart. Type a chord on the line
above, lined up over the syllable it goes with. Tap **Chords in lyrics** to see the same chart with
chords in brackets inside the lyrics instead; ChartStand remembers the view you last used.
Either way the song is saved the same, with chords in brackets right before the syllable: `Amazing [G]grace how [C]sweet`.
Section names end with a colon: `Verse 1:`, `Chorus:`. ChordPro directives such as
`{title: }`, `{key: }`, `{soc}`/`{eoc}` and `{c: comment}` also work.

## Moving the cursor in Edit song
While you type in the chart or Notes box in Edit song, a bar of buttons sits just above the keyboard:
◀ and ▶ move the cursor one letter or space, ▲ and ▼ move it one line up or down (keeping its column),
and ⌫ Delete removes the letter before the cursor. Hold a button to keep going. The bar goes away when
you tap outside the box.

## Formatting
Tap **Aa** on an open song, or go to Settings > Chart formatting, to set lyric size, chord size
(as a share of the lyric size), line spacing, space between sections, and section labels:
show or hide them all, set their size, and show, hide or color Verse, Pre-chorus, Chorus,
Bridge and Other labels separately. A− and A+ on a song still make just that song bigger or smaller.

## Pages
An open song shows one column in portrait and two in landscape (Settings > Columns). Each page is one
screen. A song fills each column and page before going on to the next, so a verse or chorus may
carry on into the next column or page. Make the text smaller and a short song fits on one page. Tapping the middle of the chart hides the top bar,
which gives the song more room.

## Key
A song's key can only be changed in **Edit song** (open a song, tap ••• then Edit song). Under
"Play in key", − and + move the chords up or down, and "Rewrite chords in this key" makes that the
chart's own key. Nothing changes until you tap Save. Song views, set pages and lists show the key
but have no controls for it, so browsing can't change it by accident.

## Sets
A set opens read-only, so nothing in it can be moved or removed by accident on stage: tapping a
song plays the set from there. Tap **Edit** on the set page to rename it, change its date or band,
add songs, reorder them with ▲ ▼, remove them with ✕, archive it or delete it, then tap **Done**.
New and duplicated sets open in Edit. While a set is playing, the song menu has no "Add to a set".
Archiving from the Sets list (the row button and Select) works as before.

## Pedal
Default keys: next = Right arrow, Down arrow, Page Down, Space; previous = Left arrow, Up arrow, Page Up.
Use Settings > Learn pedal if yours sends something else.
