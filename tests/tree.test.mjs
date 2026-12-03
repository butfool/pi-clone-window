import assert from "node:assert/strict";
import test from "node:test";

import {
	branchPrefix,
	collectAncestors,
	collectDescendants,
	displayName,
	findChildren,
	formatAge,
	formatTimes,
	renderLines,
	renderTree,
} from "../src/tree.ts";

function session(overrides) {
	return {
		path: "/sessions/a.jsonl",
		id: "aaaaaaaa-0000-0000-0000-000000000000",
		created: new Date("2026-12-01T10:00:00Z"),
		modified: new Date("2026-12-01T10:00:00Z"),
		messageCount: 1,
		firstMessage: "",
		...overrides,
	};
}

const root = session({ path: "/sessions/root.jsonl", id: "root-0000" });
const childA = session({
	path: "/sessions/a.jsonl",
	id: "child-a000",
	name: "ChildA",
	parentSessionPath: "/sessions/root.jsonl",
	modified: new Date("2026-12-01T12:00:00Z"),
	messageCount: 4,
});
const childB = session({
	path: "/sessions/b.jsonl",
	id: "child-b000",
	parentSessionPath: "/sessions/root.jsonl",
	modified: new Date("2026-12-01T11:00:00Z"),
	messageCount: 2,
});
const grandchild = session({
	path: "/sessions/g.jsonl",
	id: "grand-0000",
	parentSessionPath: "/sessions/a.jsonl",
	modified: new Date("2026-12-01T13:00:00Z"),
});

const sessions = [root, childA, childB, grandchild];

test("findChildren returns the sessions whose parent is the given file", () => {
	assert.deepEqual(
		findChildren(sessions, "/sessions/root.jsonl").map((s) => s.id),
		["child-a000", "child-b000"],
	);
	assert.deepEqual(findChildren(sessions, "/sessions/nowhere.jsonl"), []);
});

test("findChildren orders the newest child first", () => {
	const children = findChildren(sessions, "/sessions/root.jsonl");
	assert.equal(children[0].id, "child-a000");
});

test("collectDescendants walks the whole subtree, depth first", () => {
	const descendants = collectDescendants(sessions, "/sessions/root.jsonl");
	assert.deepEqual(
		descendants.map((node) => [node.session.id, node.depth]),
		[
			["child-a000", 1],
			["grand-0000", 2],
			["child-b000", 1],
		],
	);
});

test("collectDescendants stops at a cycle", () => {
	const a = session({ path: "/a.jsonl", id: "a", parentSessionPath: "/b.jsonl" });
	const b = session({ path: "/b.jsonl", id: "b", parentSessionPath: "/a.jsonl" });
	const descendants = collectDescendants([a, b], "/a.jsonl");
	assert.deepEqual(
		descendants.map((node) => node.session.id),
		["b"],
	);
});

test("collectAncestors returns the parent chain, nearest first", () => {
	const ancestors = collectAncestors(sessions, "/sessions/g.jsonl");
	assert.deepEqual(
		ancestors.map((node) => node.session.id),
		["child-a000", "root-0000"],
	);
	assert.deepEqual(collectAncestors(sessions, "/sessions/root.jsonl"), []);
});

test("displayName falls back to the short id", () => {
	assert.equal(displayName(childA), "ChildA");
	assert.equal(displayName(childB), "child-b0");
});

test("renderLines reports the current session and the children", () => {
	const lines = renderLines(root, collectDescendants(sessions, "/sessions/root.jsonl"), []);
	assert.ok(lines.includes("  name      root-000"));
	assert.ok(lines.includes("Child sessions (3)"));
	assert.ok(lines.some((line) => line.includes("ChildA") && line.includes("4 msg")));
	assert.ok(lines.some((line) => line.trimStart().startsWith("grand-00")));
});

test("renderLines says so when there is no child", () => {
	const lines = renderLines(root, [], []);
	assert.ok(lines.includes("No child sessions."));
});

test("branchPrefix keeps a line only while the ancestor has another sibling", () => {
	const nodes = [
		{ session: childA, depth: 1 },
		{ session: grandchild, depth: 2 },
		{ session: childB, depth: 1 },
	];
	assert.equal(branchPrefix(nodes, 0), "├─ ");
	assert.equal(branchPrefix(nodes, 1), "│  └─ ");
	assert.equal(branchPrefix(nodes, 2), "└─ ");
});

test("formatAge reads a time within the last day as how long ago it was", () => {
	const now = new Date("2026-12-01T12:00:00Z");
	assert.equal(formatAge(new Date("2026-12-01T12:00:00Z"), now), "<1m ago");
	assert.equal(formatAge(new Date("2026-12-01T11:40:00Z"), now), "20m ago");
	assert.equal(formatAge(new Date("2026-12-01T09:00:00Z"), now), "3h ago");
	assert.equal(formatAge(new Date("2026-12-01T09:25:00Z"), now), "2h 35m ago");
});

test("formatAge keeps the date once a day has passed", () => {
	const now = new Date("2026-12-02T12:00:00Z");
	const older = formatAge(new Date("2026-12-01T11:00:00Z"), now);
	assert.match(older, /^2026-12-01 \d{2}:\d{2}$/);
	assert.equal(older.includes("ago"), false);
});

test("formatTimes shows the created time and the updated time", () => {
	const now = new Date("2026-12-01T13:00:00Z");
	const text = formatTimes(
		session({
			created: new Date("2026-12-01T12:30:00Z"),
			modified: new Date("2026-12-01T12:55:00Z"),
		}),
		now,
	);
	assert.equal(text, "created 30m ago · updated 5m ago");
});

test("renderTree shows the same tree from the root and from a child", () => {
	const descendants = collectDescendants(sessions, root.path);
	const fromRoot = renderTree(root, descendants, root.path);
	const fromChild = renderTree(root, descendants, childA.path);
	assert.deepEqual(
		fromRoot.map((row) => [row.name, row.prefix]),
		fromChild.map((row) => [row.name, row.prefix]),
	);
	assert.deepEqual(
		fromRoot.map((row) => row.name),
		["root-000", "ChildA", "grand-00", "child-b0"],
	);
	assert.equal(fromRoot[0].current, true);
	assert.equal(fromChild[0].ancestor, true);
	assert.equal(fromChild[1].current, true);
	assert.equal(fromChild[1].ancestor, false);
});
