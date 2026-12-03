// Clone the active branch into a new Pi session and open it in another Herdr tab, pane, or space.
//
// The current window stays on the parent session. The built-in /clone calls ctx.fork(), which
// replaces the running session, so this extension never calls it. It writes the branch with
// SessionManager.createBranchedSession() and starts `pi --session <file>` through herdr-app.
//
//   /cl [name]                 new tab in the current space
//   /cl right [name]           split the current tab to the right
//   /cl down [name]            split the current tab downward
//   /cl space <name>           new space
//   /cl <placement> [name] -- task
//   /clt [name]                same as /cl tab
//   /clr [name]                same as /cl right
//
// A name is passed to `pi --name` and, for a new tab, to `tab.new --name`. A newer
// title-renamer-state entry is appended so the child restores this name instead of the title it
// copied from the parent. Herdr's agent list treats an all-digit label as an automatic tab number
// and shows the program name instead, so a name needs a letter to appear there.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { SessionManager } from "@earendil-works/pi-coding-agent";

export type Placement = "right" | "down" | "tab" | "space";

export interface ParsedArgs {
	placement: Placement;
	name?: string;
	task?: string;
}

export interface HerdrTerminal {
	terminal: string;
	pane: string;
}

export interface HerdrTab {
	id: string;
	name: string;
	terminals: HerdrTerminal[];
}

export interface HerdrSpace {
	id: string;
	name: string;
	tabs: HerdrTab[];
}

export interface HerdrLayout {
	spaces: HerdrSpace[];
}

const PLACEMENTS = ["right", "down", "tab", "space"] as const;

function isPlacement(value: string): value is Placement {
	return (PLACEMENTS as readonly string[]).includes(value);
}

/** Split `/cl` arguments into a placement, a display name, and the task after ` -- `. */
export function parseArgs(raw: string, forcedPlacement?: Placement): ParsedArgs {
	const source = forcedPlacement === undefined ? raw : `${forcedPlacement} ${raw}`;
	const separator = source.indexOf(" -- ");
	const head = (separator === -1 ? source : source.slice(0, separator)).trim();
	const taskText = separator === -1 ? undefined : source.slice(separator + 4).trim();
	const task = taskText && taskText.length > 0 ? taskText : undefined;
	const [placementWord, ...rest] = head.split(/\s+/).filter(Boolean);

	if (placementWord === undefined) {
		return { placement: "tab", ...(task !== undefined ? { task } : {}) };
	}
	if (!isPlacement(placementWord)) {
		if (forcedPlacement !== undefined) {
			throw new Error(
				`Unknown placement "${placementWord}". Use right, down, tab, or space. Put the task after " -- ".`,
			);
		}
		const name = [placementWord, ...rest].join(" ").trim();
		return { placement: "tab", ...(name.length > 0 ? { name } : {}), ...(task !== undefined ? { task } : {}) };
	}

	const name = rest.join(" ").trim();
	if (placementWord === "space" && name.length === 0) {
		throw new Error("A space needs a name: /cl space <name>");
	}
	return {
		placement: placementWord,
		...(name.length > 0 ? { name } : {}),
		...(task !== undefined ? { task } : {}),
	};
}

/** Find the pane running this Pi process by the terminal id Herdr injects as HC_TERMINAL_ID. */
export function locateTerminal(
	layout: HerdrLayout,
	terminalId: string,
): { space: HerdrSpace; tab: HerdrTab; pane: string } {
	for (const space of layout.spaces) {
		for (const tab of space.tabs) {
			for (const terminal of tab.terminals) {
				if (terminal.terminal === terminalId) {
					return { space, tab, pane: terminal.pane };
				}
			}
		}
	}
	throw new Error(`Herdr has no terminal ${terminalId}. The window layout may have changed; run /cl again.`);
}

export interface HerdrInvocation {
	command: string;
	args: string[];
	description: string;
}

/** The `herdr-app do` command that opens the child, including its tab name when one was given. */
export function herdrInvocation(
	here: { space: HerdrSpace; tab: HerdrTab; pane: string },
	placement: ParsedArgs,
	argv: string[],
): HerdrInvocation {
	const argvJson = JSON.stringify(argv);

	if (placement.placement === "right" || placement.placement === "down") {
		return {
			command: "pane.split",
			args: ["--direction", placement.placement, "--pane", here.pane, "--argv", argvJson],
			description: `a pane ${placement.placement === "right" ? "to the right" : "below"}`,
		};
	}

	if (placement.placement === "tab") {
		return {
			command: "tab.new",
			args: [
				"--space",
				here.space.id,
				...(placement.name !== undefined ? ["--name", placement.name] : []),
				"--argv",
				argvJson,
				"--focus",
				"false",
			],
			description: `a new tab in "${here.space.name}"`,
		};
	}

	return {
		command: "space.new",
		args: ["--argv", argvJson, "--focus", "false"],
		description: `a new space named "${placement.name ?? ""}"`,
	};
}

/** `pi --session <file> [--name <name>] [task]`, the program the new terminal runs. */
export function childArgv(sessionFile: string, name: string | undefined, task: string | undefined): string[] {
	const argv = ["pi", "--session", sessionFile];
	if (name !== undefined) {
		argv.push("--name", name);
	}
	if (task !== undefined) {
		argv.push(task);
	}
	return argv;
}

/**
 * Write the active branch into a new session file without touching the live session.
 *
 * `createBranchedSession()` mutates the SessionManager it is called on, so it runs on a manager
 * opened from the session file. Re-reading the file leaves out a response still streaming in memory.
 */
export function cloneSessionFile(ctx: ExtensionContext): string {
	const sessionFile = ctx.sessionManager.getSessionFile();
	if (!sessionFile) {
		throw new Error("This session is not persisted. Restart Pi without --no-session.");
	}

	const leafId = ctx.sessionManager.getLeafId();
	if (!leafId) {
		throw new Error("Nothing to clone yet. Send a message first.");
	}

	const fresh = SessionManager.open(sessionFile);
	if (fresh.getEntry(leafId) === undefined) {
		throw new Error(
			"The current turn has not been written to the session file yet. Wait for it to finish, then clone.",
		);
	}

	const branched = fresh.createBranchedSession(leafId);
	if (!branched) {
		throw new Error("Pi did not create a session file for the clone.");
	}
	return branched;
}

/**
 * Append a title-renamer state so the child restores this name instead of the parent's.
 *
 * A clone copies the parent's state entry. On startup pi-title-renamer writes the latest one to the
 * terminal title. The branched session already has content, so the entry appends straight to its file.
 */
export function recordChildTitle(sessionFile: string, name: string): void {
	const session = SessionManager.open(sessionFile);
	session.appendCustomEntry("title-renamer-state", {
		autoRenamed: false,
		title: name,
		triggeredAt: new Date().toISOString(),
		model: "",
		manual: true,
		warnings: [],
	});
}

async function cloneIntoWindow(
	pi: ExtensionAPI,
	args: string,
	ctx: ExtensionContext,
	forcedPlacement?: Placement,
): Promise<void> {
	const terminalId = process.env.HC_TERMINAL_ID;
	if (!terminalId) {
		ctx.ui.notify("/cl only works inside a Herdr terminal (HC_TERMINAL_ID is not set).", "error");
		return;
	}

	let parsed: ParsedArgs;
	try {
		parsed = parseArgs(args, forcedPlacement);
	} catch (error) {
		ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
		return;
	}

	const layoutResult = await pi.exec("herdr-app", ["ls"]);
	if (layoutResult.code !== 0) {
		throw new Error(`herdr-app ls failed: ${layoutResult.stderr.trim() || `exit ${layoutResult.code}`}`);
	}
	const here = locateTerminal(JSON.parse(layoutResult.stdout) as HerdrLayout, terminalId);

	const sessionFile = cloneSessionFile(ctx);
	if (parsed.name !== undefined) {
		recordChildTitle(sessionFile, parsed.name);
	}
	const invocation = herdrInvocation(here, parsed, childArgv(sessionFile, parsed.name, parsed.task));

	const opened = await pi.exec("herdr-app", ["do", invocation.command, ...invocation.args]);
	if (opened.code !== 0) {
		throw new Error(
			`herdr-app do ${invocation.command} failed: ${opened.stderr.trim() || opened.stdout.trim() || `exit ${opened.code}`}. The cloned session file is ${sessionFile}`,
		);
	}

	ctx.ui.notify(
		`Cloned this session into ${invocation.description}${parsed.task ? " with the task queued" : ""}.`,
		"info",
	);
}

/** Register the commands that clone the current session into another Herdr window. */
export function registerCloneCommands(pi: ExtensionAPI): void {
	pi.registerCommand("cl", {
		description: "Clone into a new Herdr tab: /cl [name] | right [name] | down [name] | space <name> [-- task]",
		handler: (args, ctx) => cloneIntoWindow(pi, args, ctx),
	});

	pi.registerCommand("clt", {
		description: "Clone into a new Herdr tab: /clt [name] [-- task]",
		handler: (args, ctx) => cloneIntoWindow(pi, args, ctx, "tab"),
	});

	pi.registerCommand("clr", {
		description: "Clone into a Herdr pane on the right: /clr [name] [-- task]",
		handler: (args, ctx) => cloneIntoWindow(pi, args, ctx, "right"),
	});
}
