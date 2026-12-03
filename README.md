# @butcool/pi-clone-window

Clone the current Pi session into a new Herdr tab, pane, or space, and show the tree of sessions it forked. The current window stays on the parent session.

## What it solves

Pi's built-in `/clone` forks the session and switches the current window to the child. This extension writes the same branched session file and opens it in another Herdr terminal, so both sessions remain open.

The child starts with the parent's active branch. Its session header records the parent file in `parentSession`. Later turns append to one file or the other. The two sessions share the working directory; there is no git worktree.

`/child` shows the relation the other way: the whole tree the current session belongs to, from the root of the chain down, with the facts that matter while several clones run side by side.

## Install

```bash
pi install npm:@butcool/pi-clone-window
```

Requires Pi 1.7.0 or newer, and the `herdr-app` command from the Herdr desktop app. The clone command runs only inside a Herdr terminal, where `HC_TERMINAL_ID` is set.

## Commands

```text
/cl [name]                 new tab in the current space
/cl right [name]           split the current tab to the right
/cl down [name]            split the current tab downward
/cl space <name>           new space; the name is required
/cl <placement> [name] -- task
/clt [name]                same as /cl tab
/clr [name]                same as /cl right
/child                     the whole tree the current session belongs to
```

Text after ` -- ` is the child's first prompt.

## Cloning

A name is written in three places:

- `pi --name` sets the Pi session name when the child starts.
- A `title-renamer-state` entry is appended to the child file, so pi-title-renamer restores this name instead of the title copied from the parent.
- `tab.new --name` names a new tab. Herdr's agent list drops an all-digit label because it uses the same test for an automatic tab number, then shows the program name. A name needs a letter to appear in that list.

A new tab or space keeps the current terminal focused. A response that is still streaming is not in the session file yet; the command fails and asks you to wait until the turn is written.

## The session tree

A forked session records its parent in the session file header, under `parentSession`. The built-in `/resume` draws that relation as a tree, but only inside the session picker. `/child` shows it for the session you are in right now, above the editor.

The tree always starts at the root of the current session's chain, so it looks the same from a parent and from one of its children. The current session is drawn in the accent color, a session it was forked from in the warning color, and the branches fade with depth. The tree uses box-drawing characters: `├─` for a branch that continues below, `└─` for the last one, and `│` for the line that connects the levels.

Each row is numbered. Press that number to switch the current window to that session, or Esc to close the panel. Every row shows the session's name, id, message count, when it was created, and when it was last updated, each in its own color. A time within the last day reads as how long ago it was; an older time keeps its date.

Only the sessions in the current session's directory are read, which is where a clone is written.

## Development

```bash
npm install
npm run typecheck
npm test
```

## License

MIT
