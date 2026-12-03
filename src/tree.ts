// Show the current session and the sessions forked from it.
//
// A forked session records its parent in the session file header, under `parentSession`. The
// built-in /resume already draws that relation as a tree, but only inside the session picker.
// This command shows the same relation for the session you are in right now, with the facts that
// matter while several clones run side by side: name, id, message count, when it was created, and
// when it last changed.
//
//   /child            the whole tree the current session belongs to

import { basename } from "node:path";
import type { ExtensionAPI, ExtensionContext, SessionEntry } from "@earendil-works/pi-coding-agent";
import { SessionManager, type Theme, type ThemeColor } from "@earendil-works/pi-coding-agent";
import { Container, Text } from "@earendil-works/pi-tui";

export interface SessionSummary {
	path: string;
	id: string;
	name?: string;
	parentSessionPath?: string;
	created: Date;
	modified: Date;
	messageCount: number;
	firstMessage: string;
}

export interface ChildNode {
	session: SessionSummary;
	depth: number;
}

/** The path key used to compare a session's `parentSession` with a session file path. */
function pathKey(path: string): string {
	return path.replace(/\\/g, "/");
}

/** Sessions whose parent is `parentPath`, ordered by their most recent activity. */
export function findChildren(sessions: SessionSummary[], parentPath: string): SessionSummary[] {
	const parent = pathKey(parentPath);
	return sessions
		.filter((session) => session.parentSessionPath !== undefined && pathKey(session.parentSessionPath) === parent)
		.sort((a, b) => b.modified.getTime() - a.modified.getTime());
}

/**
 * Every session below `rootPath`, depth first, newest child first.
 *
 * A cycle would make this recurse forever, so a session already on the path is skipped.
 */
export function collectDescendants(sessions: SessionSummary[], rootPath: string): ChildNode[] {
	const nodes: ChildNode[] = [];
	const seen = new Set<string>([pathKey(rootPath)]);

	const walk = (parentPath: string, depth: number): void => {
		for (const child of findChildren(sessions, parentPath)) {
			const key = pathKey(child.path);
			if (seen.has(key)) {
				continue;
			}
			seen.add(key);
			nodes.push({ session: child, depth });
			walk(child.path, depth + 1);
		}
	};

	walk(rootPath, 1);
	return nodes;
}

/** The chain of ancestors above `sessionPath`, nearest first. */
export function collectAncestors(sessions: SessionSummary[], sessionPath: string): ChildNode[] {
	const byPath = new Map(sessions.map((session) => [pathKey(session.path), session]));
	const chain: ChildNode[] = [];
	const seen = new Set<string>([pathKey(sessionPath)]);
	let current = byPath.get(pathKey(sessionPath));

	while (current?.parentSessionPath !== undefined) {
		const parent = byPath.get(pathKey(current.parentSessionPath));
		if (!parent || seen.has(pathKey(parent.path))) {
			break;
		}
		seen.add(pathKey(parent.path));
		chain.push({ session: parent, depth: chain.length + 1 });
		current = parent;
	}

	return chain;
}

/** The display name of a session, falling back to its short id. */
export function displayName(session: SessionSummary): string {
	return session.name ?? session.id.slice(0, 8);
}

const DAY_MS = 24 * 60 * 60 * 1000;

function formatAbsolute(date: Date): string {
	const pad = (value: number): string => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** A time within the last day reads as how long ago it was; anything older keeps its date. */
export function formatAge(date: Date, now: Date): string {
	const elapsed = now.getTime() - date.getTime();
	if (elapsed < 0 || elapsed >= DAY_MS) {
		return formatAbsolute(date);
	}
	const minutes = Math.floor(elapsed / 60000);
	if (minutes < 1) {
		return "<1m ago";
	}
	if (minutes < 60) {
		return `${minutes}m ago`;
	}
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	return rest === 0 ? `${hours}h ago` : `${hours}h ${rest}m ago`;
}

/** The times shown beside a session: when it was created and when it last changed. */
export function formatTimes(session: SessionSummary, now: Date): string {
	return `created ${formatAge(session.created, now)} · updated ${formatAge(session.modified, now)}`;
}

function truncate(text: string, width: number): string {
	if (text.length <= width) {
		return text;
	}
	return width <= 1 ? text.slice(0, width) : `${text.slice(0, width - 1)}…`;
}

/** The facts shown beside a session name, each drawn in its own colour. */
export interface RowFacts {
	id: string;
	messages: string;
	created: string;
	updated: string;
}

/** One row of the tree: the branch prefix, the session name, and the facts beside it. */
export interface TreeRow {
	/** The box-drawing prefix that draws the branch, for example `├─ `. */
	prefix: string;
	/** The session name shown in bold. */
	name: string;
	facts: RowFacts;
	/** 0 for the current session, 1 for its children, and deeper for their children. */
	depth: number;
	/** True for the session the command was run in. */
	current: boolean;
	/** True for a session above the current one. */
	ancestor: boolean;
}

/** True when no later node shares this node's depth before the list climbs back out. */
function isLastSibling(nodes: readonly ChildNode[], index: number): boolean {
	const depth = nodes[index]?.depth ?? 0;
	for (let cursor = index + 1; cursor < nodes.length; cursor++) {
		const next = nodes[cursor];
		if (next === undefined || next.depth < depth) {
			return true;
		}
		if (next.depth === depth) {
			return false;
		}
	}
	return true;
}

/**
 * The branch prefix of one node.
 *
 * A column keeps its vertical line only while the ancestor in that column still has a sibling
 * below it. The node's own branch is `└─` when it is the last sibling and `├─` otherwise.
 */
export function branchPrefix(nodes: readonly ChildNode[], index: number): string {
	const node = nodes[index];
	if (node === undefined || node.depth <= 0) {
		return "";
	}
	let prefix = "";
	for (let depth = 1; depth < node.depth; depth++) {
		let ancestor = -1;
		for (let cursor = index; cursor >= 0; cursor--) {
			if (nodes[cursor]?.depth === depth) {
				ancestor = cursor;
				break;
			}
		}
		prefix += ancestor >= 0 && !isLastSibling(nodes, ancestor) ? "│  " : "   ";
	}
	return `${prefix}${isLastSibling(nodes, index) ? "└─ " : "├─ "}`;
}

/** The top session of the chain that contains `current`, or `current` when it has no parent here. */
export function findRoot(sessions: readonly SessionSummary[], current: SessionSummary): SessionSummary {
	const byPath = new Map(sessions.map((session) => [pathKey(session.path), session]));
	const seen = new Set<string>();
	let node = current;
	while (node.parentSessionPath !== undefined && !seen.has(pathKey(node.path))) {
		seen.add(pathKey(node.path));
		const parent = byPath.get(pathKey(node.parentSessionPath));
		if (parent === undefined) {
			break;
		}
		node = parent;
	}
	return node;
}

/**
 * The whole tree under `root`, whichever session it is viewed from.
 *
 * The session at `currentPath` is marked current. Every session between it and the root is marked
 * as an ancestor, so the same tree looks the same from a parent and from one of its children.
 */
export function renderTree(
	root: SessionSummary,
	descendants: readonly ChildNode[],
	currentPath: string,
): TreeRow[] {
	const byPath = new Map<string, SessionSummary>([
		[pathKey(root.path), root],
		...descendants.map((node) => [pathKey(node.session.path), node.session] as const),
	]);
	const ancestors = new Set<string>();
	const seen = new Set<string>();
	let cursor = byPath.get(pathKey(currentPath));
	while (cursor?.parentSessionPath !== undefined && !seen.has(pathKey(cursor.path))) {
		seen.add(pathKey(cursor.path));
		const parent = byPath.get(pathKey(cursor.parentSessionPath));
		if (parent === undefined) {
			break;
		}
		ancestors.add(pathKey(parent.path));
		cursor = parent;
	}

	const now = new Date();
	const rowFor = (session: SessionSummary, prefix: string, depth: number): TreeRow => ({
		prefix,
		name: displayName(session),
		facts: {
			id: session.id.slice(0, 8),
			messages: `${session.messageCount} msg`,
			created: formatAge(session.created, now),
			updated: formatAge(session.modified, now),
		},
		depth,
		current: pathKey(session.path) === pathKey(currentPath),
		ancestor: ancestors.has(pathKey(session.path)),
	});

	return [
		rowFor(root, "", 0),
		...descendants.map((node, index) => rowFor(node.session, branchPrefix(descendants, index), node.depth)),
	];
}

/** The plain text of the panel, so the layout can be checked without a terminal. */
export function renderLines(
	current: SessionSummary,
	descendants: ChildNode[],
	ancestors: ChildNode[],
): string[] {
	const lines: string[] = [];

	lines.push("Current session");
	lines.push(`  name      ${displayName(current)}`);
	lines.push(`  id        ${current.id}`);
	lines.push(`  file      ${basename(current.path)}`);
	lines.push(`  messages  ${current.messageCount}`);
	lines.push(`  ${formatTimes(current, new Date())}`);
	if (current.firstMessage.length > 0) {
		lines.push(`  first     ${truncate(current.firstMessage.replace(/\s+/g, " "), 60)}`);
	}

	if (ancestors.length > 0) {
		lines.push("");
		lines.push("Forked from");
		for (const node of ancestors) {
			lines.push(`  ${"  ".repeat(node.depth - 1)}${displayName(node.session)}  ${node.session.id.slice(0, 8)}`);
		}
	}

	lines.push("");
	if (descendants.length === 0) {
		lines.push("No child sessions.");
	} else {
		lines.push(`Child sessions (${descendants.length})`);
		for (const node of descendants) {
			const session = node.session;
			const indent = "  ".repeat(node.depth);
			lines.push(
				`${indent}${displayName(session)}  ${session.id.slice(0, 8)} · ${session.messageCount} msg · ${formatTimes(session, new Date())}`,
			);
		}
	}

	return lines;
}

/** The sessions in the current session's directory. A clone is written beside its parent, so this covers the tree. */
export async function loadSessions(cwd: string, sessionDir: string): Promise<SessionSummary[]> {
	const sessions = await SessionManager.list(cwd, sessionDir);
	return sessions.map((session) => ({
		path: session.path,
		id: session.id,
		...(session.name !== undefined ? { name: session.name } : {}),
		...(session.parentSessionPath !== undefined ? { parentSessionPath: session.parentSessionPath } : {}),
		created: session.created,
		modified: session.modified,
		messageCount: session.messageCount,
		firstMessage: session.firstMessage,
	}));
}

/** The text of the first user message, used as a one-line summary of the session. */
export function firstUserMessageText(entries: SessionEntry[]): string {
	for (const entry of entries) {
		if (entry.type !== "message" || entry.message.role !== "user") {
			continue;
		}
		const content = entry.message.content;
		if (typeof content === "string") {
			return content.trim();
		}
		return content
			.map((part) => (part.type === "text" ? part.text : ""))
			.join(" ")
			.trim();
	}
	return "";
}

/** The summary of the running session, read from the session file on disk. */
export function currentSessionSummary(ctx: ExtensionContext): SessionSummary {
	const sessionFile = ctx.sessionManager.getSessionFile();
	if (!sessionFile) {
		throw new Error("This session is not persisted. Restart Pi without --no-session.");
	}
	const header = ctx.sessionManager.getHeader();
	const entries = ctx.sessionManager.getEntries();
	const sessionName = ctx.sessionManager.getSessionName();

	return {
		path: sessionFile,
		id: ctx.sessionManager.getSessionId(),
		...(sessionName !== undefined ? { name: sessionName } : {}),
		...(header?.parentSession !== undefined ? { parentSessionPath: header.parentSession } : {}),
		created: header?.timestamp !== undefined ? new Date(header.timestamp) : new Date(),
		modified: new Date(),
		messageCount: entries.filter((entry) => entry.type === "message").length,
		firstMessage: firstUserMessageText(entries),
	};
}

/** The color a row is drawn in: the current session stands out, deeper children fade. */
function rowColor(theme: Theme, row: TreeRow): ThemeColor {
	if (row.current) {
		return "accent";
	}
	if (row.ancestor) {
		return "warning";
	}
	return row.depth === 1 ? "text" : row.depth === 2 ? "muted" : "dim";
}

/** One row of the tree. The name follows the row's role; each fact has its own colour. */
export function renderRow(theme: Theme, row: TreeRow, index: number): string {
	const prefix = row.prefix.length > 0 ? theme.fg("borderMuted", row.prefix) : "";
	const marker = theme.fg("muted", `${index + 1} `);
	const name = theme.bold(theme.fg(rowColor(theme, row), row.name));
	const id = theme.fg("dim", row.facts.id);
	const messages = theme.fg("muted", row.facts.messages);
	const created = theme.fg("success", row.facts.created);
	const updated = theme.fg("warning", row.facts.updated);
	const gap = theme.fg("borderMuted", " · ");
	return `${marker}${prefix}${name}  ${id}${gap}${messages}${gap}${created}${gap}${updated}`;
}

/** Register the command that shows the session tree above the editor. */
export function registerTreeCommand(pi: ExtensionAPI): void {
	const WIDGET_KEY = "child-sessions";
	let clearWidget: (() => void) | undefined;

	/** Hide the panel and stop listening for keys. */
	const hide = (): void => {
		clearWidget?.();
		clearWidget = undefined;
	};

	pi.registerCommand("child", {
		description: "Show the current session, its parent, and the sessions forked from it above the editor: /child",
		handler: async (args, ctx) => {
			if (!ctx.hasUI) {
				ctx.ui.notify("/child needs the interactive UI.", "error");
				return;
			}

			hide();

			let current: SessionSummary;
			try {
				current = currentSessionSummary(ctx);
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
				return;
			}

			const state: { rows: TreeRow[]; note: string; targets: SessionSummary[] } = {
				rows: [],
				note: "Loading child sessions…",
				targets: [],
			};

			const showPanel = (): void => {
				ctx.ui.setWidget(WIDGET_KEY, (tui, theme) => {
					const container = new Container();
					container.addChild(new Text(theme.bold(theme.fg("accent", "Session tree")), 0, 0));
					for (const [index, row] of state.rows.entries()) {
						container.addChild(new Text(renderRow(theme, row, index), 0, 0));
					}
					container.addChild(new Text(theme.fg("dim", state.note), 0, 0));
					return {
						render: (width: number) => container.render(width),
						invalidate: () => container.invalidate(),
					};
				});
			};

			showPanel();

			// Reading every session file blocks, so it runs after the panel is already on screen.
			void loadSessions(ctx.cwd, ctx.sessionManager.getSessionDir())
				.then((sessions) => {
					if (clearWidget === undefined) {
						return;
					}
					const root = findRoot(sessions, current);
					const descendants = collectDescendants(sessions, root.path);
					state.rows = renderTree(root, descendants, current.path);
					state.targets = [root, ...descendants.map((node) => node.session)];
					state.note =
						descendants.length === 0
							? "No child sessions."
							: `${descendants.length} child session${descendants.length === 1 ? "" : "s"} · press a number to switch, Esc to close`;
					showPanel();
				})
				.catch((error: unknown) => {
					ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
					hide();
				});

			const unsubscribe = ctx.ui.onTerminalInput((data) => {
				const digit = data.match(/^[1-9]$/)?.[0];
				if (digit !== undefined) {
					const target = state.targets[Number(digit) - 1];
					if (target !== undefined) {
						hide();
						if (target.path !== current.path) {
							void ctx.switchSession(target.path);
						}
						return { consume: true };
					}
				}
				if (data === "\x1b") {
					hide();
					return { consume: true };
				}
				hide();
				return undefined;
			});
			clearWidget = () => {
				unsubscribe();
				ctx.ui.setWidget(WIDGET_KEY, undefined);
			};
		},
	});

	pi.on("agent_start", () => {
		hide();
	});
}
