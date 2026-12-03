# Changelog

## [0.2.0] - 2026-12-02

Merges the session tree into this package.

- Adds `/child` to show the tree the current session belongs to, from the root of the chain down.
- Numbers every row so the current window can switch to any session in the tree.
- Shows the created time and the last updated time of each session, reading a time within the last day as how long ago it was.

## [0.1.0] - 2026-12-01

First release.

- Adds `/cl`, `/clt`, and `/clr` to clone the active branch into a new Herdr tab, pane, or space.
- Leaves the current window on the parent session.
- Passes the name to `pi --name` and to the new tab, and records it for pi-title-renamer.
