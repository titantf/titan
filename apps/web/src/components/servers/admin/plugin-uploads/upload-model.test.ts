// The words of the plugin upload pages, and the form they send.
import { describe, expect, test } from "bun:test";

import {
	emptyTargets,
	type PluginUploadDetail,
	type PluginUploadOptions,
	type PluginUploadSummary,
} from "@hype/contracts/staff-plugin-uploads";

import {
	isMoving,
	runsText,
	sameTargets,
	savedText,
	targetsChange,
	undoOf,
	uploadForm,
	uploadPill,
	versionText,
	withTarget,
} from "./upload-model";

const counted = (
	counts: Partial<PluginUploadSummary["counts"]>,
	removed = false
) => ({
	counts: {
		failed: 0,
		loaded: 0,
		off: 0,
		removing: 0,
		waiting: 0,
		...counts,
	},
	removed,
});

const server = (id: string) =>
	({ id, name: `Server ${id}` }) as PluginUploadOptions["servers"][number];
const OPTIONS: PluginUploadOptions = {
	packs: [{ id: "p", name: "Jump", serverIds: ["d"] }],
	servers: ["a", "b", "c", "d"].map(server),
	templates: [{ id: "t", name: "Public", serverIds: ["b", "c"] }],
};

describe("the pill", () => {
	test("trouble comes first, then what still waits", () => {
		expect(uploadPill(counted({ failed: 1, loaded: 4 })).label).toBe(
			"Failed on 1"
		);
		expect(uploadPill(counted({ loaded: 4, waiting: 2 })).label).toBe(
			"Waiting on 2"
		);
		expect(uploadPill(counted({ loaded: 4 })).tone).toBe("good");
		expect(uploadPill(counted({})).label).toBe("On no server");
	});

	test("a removed upload says so until the last server let go", () => {
		expect(uploadPill(counted({ removing: 1 }, true)).label).toBe(
			"Being removed"
		);
		expect(uploadPill(counted({}, true)).label).toBe("Removed");
		expect(isMoving(counted({ removing: 1 }, true))).toBe(true);
		expect(isMoving(counted({ loaded: 1 }))).toBe(false);
	});
});

test("a save says when it loads, or that no server has it", () => {
	const saved = (counts: Partial<PluginUploadSummary["counts"]>) =>
		savedText({ ...counted(counts), name: "Jump" });
	expect(saved({ waiting: 2 })).toBe(
		"Saved Jump. It loads at the next map change"
	);
	expect(saved({})).toBe("Saved Jump. No server runs it yet");
	expect(saved({ removing: 1 })).toBe("Saved Jump. No server runs it yet");
});

describe("one server", () => {
	const name = (number: number) => `upload ${number}`;
	test("says what runs and what comes next", () => {
		expect(
			runsText({ modeOnly: false, runs: 1, state: "waiting", wants: 2 }, name)
		).toBe("Runs upload 1, goes to upload 2");
		expect(
			runsText({ modeOnly: true, runs: null, state: "waiting", wants: 2 }, name)
		).toBe("Not running, goes to upload 2. Only on maps of its game modes");
		expect(
			runsText({ modeOnly: false, runs: 2, state: "loaded", wants: 2 }, name)
		).toBe("Runs upload 2");
		expect(
			runsText({ modeOnly: false, runs: 2, state: "off", wants: 2 }, name)
		).toBe("Has upload 2");
	});

	test("a plugin without a version text goes by our count", () => {
		expect(versionText({ number: 3, version: "" })).toBe("upload 3");
		expect(versionText({ number: 3, version: "1.4" })).toBe(
			"version 1.4 (upload 3)"
		);
	});
});

describe("servers", () => {
	test("order does not make a choice different", () => {
		const one = { ...emptyTargets(), serverIds: ["a", "b"] };
		expect(sameTargets(one, { ...one, serverIds: ["b", "a"] })).toBe(true);
		expect(sameTargets(one, withTarget(one, "serverIds", "a", false))).toBe(
			false
		);
	});

	test("a change names the servers that get it and lose it", () => {
		const text = targetsChange(
			{ ...emptyTargets(), serverIds: ["a"] },
			{ ...emptyTargets(), packIds: ["p"], templateIds: ["t"] },
			OPTIONS
		);
		expect(text).toContain("Goes to 3 servers: Server b, Server c, Server d.");
		expect(text).toContain("Comes off 1 server: Server a.");
	});

	test("the same servers chosen another way change nothing", () => {
		expect(
			targetsChange(
				{ ...emptyTargets(), templateIds: ["t"] },
				{ ...emptyTargets(), serverIds: ["b", "c"] },
				OPTIONS
			)
		).toBe("The same servers run it, chosen another way.");
	});
});

describe("undo", () => {
	const before = {
		number: 2,
		targets: { ...emptyTargets(), serverIds: ["a"] },
	};
	const after = (numbers: number[]) => ({
		revision: 9,
		versions: numbers.map(
			(number) => ({ number }) as PluginUploadDetail["versions"][number]
		),
	});

	test("remove and put back undo each other", () => {
		expect(undoOf({ kind: "remove", revision: 8 }, before, after([]))).toEqual({
			kind: "restore",
			revision: 9,
		});
		expect(undoOf({ kind: "restore", revision: 8 }, before, after([]))).toEqual(
			{ kind: "remove", revision: 9 }
		);
	});

	test("servers and version go back to what they were", () => {
		expect(
			undoOf(
				{ kind: "targets", revision: 8, targets: emptyTargets() },
				before,
				after([])
			)
		).toEqual({ kind: "targets", revision: 9, targets: before.targets });
		const back = { kind: "return", revision: 8, version: 1 } as const;
		expect(undoOf(back, before, after([1, 2]))).toEqual({
			kind: "return",
			revision: 9,
			version: 2,
		});
		expect(undoOf(back, before, after([1]))).toBeNull();
	});

	test("another try has nothing to take back", () => {
		expect(
			undoOf({ kind: "retry", serverId: "a" }, before, after([1]))
		).toBeNull();
	});
});

test("the form carries one path per file, and only what was chosen", () => {
	const files = [
		{ file: new File(["x"], "a.smx"), path: "set/plugins/a.smx" },
		{ file: new File(["y"], "a.txt"), path: "data/a.txt" },
	];
	const check = uploadForm(files, { keep: true });
	expect(check.getAll("files")).toHaveLength(2);
	expect(JSON.parse(String(check.get("paths")))).toEqual([
		"set/plugins/a.smx",
		"data/a.txt",
	]);
	expect(check.has("keep")).toBe(false);
	expect(check.has("targets")).toBe(false);
	const save = uploadForm(files, {
		keep: false,
		seen: { id: "1", revision: 4 },
		targets: emptyTargets(),
	});
	expect(save.get("keep")).toBe("0");
	expect(JSON.parse(String(save.get("seen")))).toEqual({
		id: "1",
		revision: 4,
	});
});
