import assert from "node:assert/strict";
import test from "node:test";

import { childArgv, herdrInvocation, locateTerminal, parseArgs } from "../src/clone.ts";

const here = {
	space: { id: "space-1", name: "ANYTHING", tabs: [] },
	tab: { id: "tab-1", name: "1", terminals: [] },
	pane: "pane-1",
};

const layout = {
	spaces: [
		{
			id: "space-1",
			name: "ANYTHING",
			tabs: [
				{
					id: "tab-1",
					name: "1",
					terminals: [{ terminal: "t9s", pane: "pane-1" }],
				},
			],
		},
	],
};

test("parseArgs opens a tab when no placement is given", () => {
	assert.deepEqual(parseArgs(""), { placement: "tab" });
	assert.deepEqual(parseArgs("Name996"), { placement: "tab", name: "Name996" });
});

test("parseArgs reads a placement, a multi-word name, and the task", () => {
	assert.deepEqual(parseArgs("right Review auth"), { placement: "right", name: "Review auth" });
	assert.deepEqual(parseArgs("down Review auth -- inspect the login bug"), {
		placement: "down",
		name: "Review auth",
		task: "inspect the login bug",
	});
});

test("parseArgs accepts the placement a shortcut command forces", () => {
	assert.deepEqual(parseArgs("Name996", "right"), { placement: "right", name: "Name996" });
	assert.deepEqual(parseArgs("", "tab"), { placement: "tab" });
});

test("parseArgs treats a word that is not a placement as the tab name", () => {
	assert.deepEqual(parseArgs("beside"), { placement: "tab", name: "beside" });
});

test("parseArgs keeps the words after a placement as the name and requires a space name", () => {
	assert.deepEqual(parseArgs("right beside"), { placement: "right", name: "beside" });
	assert.throws(() => parseArgs("space"), /A space needs a name/);
	assert.throws(() => parseArgs("", "space"), /A space needs a name/);
});

test("locateTerminal returns the space, tab, and pane of the running terminal", () => {
	assert.deepEqual(locateTerminal(layout, "t9s"), {
		space: layout.spaces[0],
		tab: layout.spaces[0].tabs[0],
		pane: "pane-1",
	});
	assert.throws(() => locateTerminal(layout, "missing"), /Herdr has no terminal missing/);
});

test("herdrInvocation names a new tab and leaves focus where it is", () => {
	const invocation = herdrInvocation(here, { placement: "tab", name: "Name996" }, ["pi", "--session", "child.jsonl"]);
	assert.equal(invocation.command, "tab.new");
	assert.deepEqual(invocation.args, [
		"--space",
		"space-1",
		"--name",
		"Name996",
		"--argv",
		'["pi","--session","child.jsonl"]',
		"--focus",
		"false",
	]);
});

test("herdrInvocation splits the current pane without naming the tab", () => {
	const invocation = herdrInvocation(here, { placement: "right", name: "Name996" }, ["pi", "--session", "child.jsonl"]);
	assert.equal(invocation.command, "pane.split");
	assert.deepEqual(invocation.args.slice(0, 4), ["--direction", "right", "--pane", "pane-1"]);
	assert.equal(invocation.args.includes("--name"), false);
});

test("childArgv passes the session, the name, and the task to pi", () => {
	assert.deepEqual(childArgv("child.jsonl", "Name996", "inspect the login bug"), [
		"pi",
		"--session",
		"child.jsonl",
		"--name",
		"Name996",
		"inspect the login bug",
	]);
	assert.deepEqual(childArgv("child.jsonl", undefined, undefined), ["pi", "--session", "child.jsonl"]);
});
