// Clone the current Pi session into another Herdr window, and show the tree of sessions it forked.
//
//   /cl [name] | right [name] | down [name] | space <name> [-- task]   clone into a new window
//   /clt [name]                                                        clone into a new tab
//   /clr [name]                                                        clone into a pane on the right
//   /child                                                              show the session tree
//
// The clone writes the branch with SessionManager.createBranchedSession() and starts
// `pi --session <file>` through herdr-app, so the current window stays on the parent session. The
// built-in /clone calls ctx.fork(), which replaces the running session, so it is never used here.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { registerCloneCommands } from "./clone.ts";
import { registerTreeCommand } from "./tree.ts";

export default function piCloneWindow(pi: ExtensionAPI): void {
	registerCloneCommands(pi);
	registerTreeCommand(pi);
}
