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
Chords go in brackets right before the syllable: `Amazing [G]grace how [C]sweet`.
Section names end with a colon: `Verse 1:`, `Chorus:`. ChordPro directives such as
`{title: }`, `{key: }`, `{soc}`/`{eoc}` and `{c: comment}` also work.

## Formatting
Tap **Aa** on an open song, or go to Settings > Chart formatting, to set lyric size, chord size
(as a share of the lyric size), line spacing, space between sections, and section labels:
show or hide them all, set their size, and show, hide or color Verse, Pre-chorus, Chorus,
Bridge and Other labels separately. A− and A+ on a song still make just that song bigger or smaller.

## Pedal
Default keys: next = Right arrow, Down arrow, Page Down, Space; previous = Left arrow, Up arrow, Page Up.
Use Settings > Learn pedal if yours sends something else.
