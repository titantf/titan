import { describe, expect, test } from "bun:test";
import type { Dock, DockAction } from "./mini-chat-dock";
import { nextDock, parseChannel, parseDock } from "./mini-chat-dock";

describe("mini chat dock", () => {
	test("reads what it stored, anything else is the side panel", () => {
		expect(parseDock("open")).toBe("open");
		expect(parseDock("collapsed")).toBe("collapsed");
		expect(parseDock("sidebar")).toBe("sidebar");
		expect(parseDock(null)).toBe("sidebar");
		expect(parseDock("floating")).toBe("sidebar");
	});

	test("pop out, fold to the pill, unfold, put back", () => {
		let dock: Dock = "sidebar";
		const steps: [DockAction, Dock][] = [
			["popOut", "open"],
			["collapse", "collapsed"],
			["expand", "open"],
			["close", "sidebar"],
		];
		for (const [action, expected] of steps) {
			dock = nextDock(dock, action);
			expect(dock).toBe(expected);
		}
	});

	test("the pill closes straight back into the side panel", () => {
		expect(nextDock("collapsed", "close")).toBe("sidebar");
	});

	test("fold and unfold do nothing where they do not apply", () => {
		expect(nextDock("sidebar", "collapse")).toBe("sidebar");
		expect(nextDock("sidebar", "expand")).toBe("sidebar");
		expect(nextDock("open", "expand")).toBe("open");
		expect(nextDock("collapsed", "collapse")).toBe("collapsed");
	});

	test("the stored channel must be a real channel id, else Global", () => {
		expect(parseChannel("1.2.3.4:27015")).toBe("1.2.3.4:27015");
		expect(parseChannel("global")).toBe("global");
		expect(parseChannel(null)).toBe("global");
		expect(parseChannel("<script>")).toBe("global");
	});
});
