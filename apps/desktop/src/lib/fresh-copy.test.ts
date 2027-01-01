/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	asked,
	ended,
	type FreshCopy,
	keptText,
	NO_COPY,
	parseKept,
	phaseOf,
	wanted,
	without,
} from "./fresh-copy";
import type { PackView } from "./types";

const pack = (key: string) =>
	({ key, local: {}, remote: {}, status: "installed" }) as unknown as PackView;
/** When the old DLC was moved away. */
const MOVED = 1000;
const PACKS = ["core", "maps-titan", "hud"].map(pack);
const outcome = (key: string, code: string | null = null) => ({
	code,
	key,
	ok: code === null,
});

/** What the next window reads back. */
const nextWindow = (now: FreshCopy): FreshCopy => ({
	...NO_COPY,
	...parseKept(keptText(now)),
});

describe("the fresh copy of Titan content", () => {
	test("comes down once, pack by pack", () => {
		let now = wanted(NO_COPY, MOVED);
		expect(phaseOf(now)).toBe("idle");
		now = asked(now, PACKS);
		expect(now.left).toEqual(["core", "maps-titan", "hud"]);
		now = ended(now, outcome("core"));
		expect(phaseOf(now)).toBe("running");
		now = ended(ended(now, outcome("maps-titan")), outcome("hud"));
		expect(phaseOf(now)).toBe("done");
		expect(keptText(now)).toBeNull();
	});

	test("a window that opens again asks for the rest only (#5649)", () => {
		let now = asked(wanted(NO_COPY, MOVED), PACKS);
		now = nextWindow(ended(now, outcome("core")));
		expect(phaseOf(now)).toBe("idle");
		expect(asked(now, PACKS).left).toEqual(["maps-titan", "hud"]);
		now = nextWindow(wanted(NO_COPY, MOVED));
		expect(asked(now, PACKS).left).toHaveLength(3);
	});

	test("one that failed is tried again by the next window, a stopped one isn't", () => {
		let now = asked(wanted(NO_COPY, MOVED), PACKS);
		now = ended(now, outcome("core", "NETWORK"));
		now = ended(now, outcome("hud", "CANCELLED"));
		expect(phaseOf(now)).toBe("running");
		now = ended(now, outcome("maps-titan"));
		expect(phaseOf(now)).toBe("failed");
		expect(asked(nextWindow(now), PACKS).left).toEqual(["core"]);
	});

	test("Cancel all and an uninstall take packs out", () => {
		const now = asked(wanted(NO_COPY, MOVED), PACKS);
		expect(without(now, ["hud"]).left).toEqual(["core", "maps-titan"]);
		expect(phaseOf(without(now))).toBe("stopped");
		expect(without(wanted(NO_COPY, MOVED)).left).toBe("all");
	});

	test("moved again in the same window: what came down stays", () => {
		let now = ended(asked(wanted(NO_COPY, MOVED), PACKS), outcome("core"));
		now = asked(wanted({ ...now, left: null }, MOVED), PACKS);
		expect(now.left).toEqual(["maps-titan", "hud"]);
		expect(phaseOf(asked(wanted(now, MOVED), [pack("core")]))).toBe("done");
	});

	test("reads only what it wrote", () => {
		for (const kept of [null, "", "{", "{}", "[]", "[1]"]) {
			expect(parseKept(kept)).toEqual({ left: null, since: null });
		}
		const kept = { left: ["core"], since: MOVED };
		expect(parseKept(keptText({ ...NO_COPY, ...kept }))).toEqual(kept);
	});

	test("goes on with what launchers up to 0.2.67 kept", () => {
		expect(parseKept("1")).toEqual({ left: "all", since: null });
		expect(parseKept('["core"]')).toEqual({ left: ["core"], since: null });
	});

	test("one that came down without a window isn't fetched again", () => {
		const at = (key: string, installedAt: number, status = "installed") =>
			({
				...pack(key),
				local: { installedAt },
				status,
			}) as unknown as PackView;
		const now = nextWindow(asked(wanted(NO_COPY, MOVED), PACKS));
		const packs = [
			at("core", MOVED + 60),
			at("maps-titan", MOVED - 60),
			at("hud", MOVED + 60, "outdated"),
		];
		expect(asked(now, packs).left).toEqual(["maps-titan", "hud"]);
		expect(asked(now, [at("core", MOVED + 60)]).left).toBeNull();
		// An older launcher didn't keep when the move was.
		expect(asked({ ...now, since: null }, packs).left).toHaveLength(3);
	});
});
