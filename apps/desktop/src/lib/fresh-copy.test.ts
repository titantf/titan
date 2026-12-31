/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	asked,
	ended,
	type FreshCopy,
	leftText,
	NO_COPY,
	parseLeft,
	phaseOf,
	wanted,
	without,
} from "./fresh-copy";
import type { PackView } from "./types";

const pack = (key: string) =>
	({ key, local: {}, remote: {}, status: "installed" }) as unknown as PackView;
const PACKS = ["core", "maps-titan", "hud"].map(pack);
const outcome = (key: string, code: string | null = null) => ({
	code,
	key,
	ok: code === null,
});

/** What the next window reads back. */
const nextWindow = (now: FreshCopy): FreshCopy => ({
	...NO_COPY,
	left: parseLeft(leftText(now.left)),
});

describe("the fresh copy of Titan content", () => {
	test("comes down once, pack by pack", () => {
		let now = wanted(NO_COPY);
		expect(phaseOf(now)).toBe("idle");
		now = asked(now, PACKS);
		expect(now.left).toEqual(["core", "maps-titan", "hud"]);
		now = ended(now, outcome("core"));
		expect(phaseOf(now)).toBe("running");
		now = ended(ended(now, outcome("maps-titan")), outcome("hud"));
		expect(phaseOf(now)).toBe("done");
		expect(leftText(now.left)).toBeNull();
	});

	test("a window that opens again asks for the rest only (#5649)", () => {
		let now = asked(wanted(NO_COPY), PACKS);
		now = nextWindow(ended(now, outcome("core")));
		expect(phaseOf(now)).toBe("idle");
		expect(asked(now, PACKS).left).toEqual(["maps-titan", "hud"]);
		now = nextWindow(wanted(NO_COPY));
		expect(asked(now, PACKS).left).toHaveLength(3);
	});

	test("one that failed is tried again by the next window, a stopped one isn't", () => {
		let now = asked(wanted(NO_COPY), PACKS);
		now = ended(now, outcome("core", "NETWORK"));
		now = ended(now, outcome("hud", "CANCELLED"));
		expect(phaseOf(now)).toBe("running");
		now = ended(now, outcome("maps-titan"));
		expect(phaseOf(now)).toBe("failed");
		expect(asked(nextWindow(now), PACKS).left).toEqual(["core"]);
	});

	test("Cancel all and an uninstall take packs out", () => {
		const now = asked(wanted(NO_COPY), PACKS);
		expect(without(now, ["hud"]).left).toEqual(["core", "maps-titan"]);
		expect(phaseOf(without(now))).toBe("stopped");
		expect(without(wanted(NO_COPY)).left).toBe("all");
	});

	test("moved again in the same window: what came down stays", () => {
		let now = ended(asked(wanted(NO_COPY), PACKS), outcome("core"));
		now = asked(wanted({ ...now, left: null }), PACKS);
		expect(now.left).toEqual(["maps-titan", "hud"]);
		expect(phaseOf(asked(wanted(now), [pack("core")]))).toBe("done");
	});

	test("reads only what it wrote", () => {
		for (const kept of [null, "", "{", "{}", "[]", "[1]"]) {
			expect(parseLeft(kept)).toBeNull();
		}
		expect(parseLeft("1")).toBe("all");
		expect(parseLeft('["core"]')).toEqual(["core"]);
	});
});
