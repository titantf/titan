/// <reference types="bun" />
// Notification copy (ux sweep): no raw ObjectIds, a single "…" for cut
// quotes, and the current brand in staff/system messages.

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { SUPPORT_SENDER } from "../lib/site";
import { quote } from "./forum/notify";
import type { PlayerContractEvent } from "./player-contracts/notify";
import { playerContractCopy } from "./player-contracts/notify";
import { workshopLabel } from "./workshop/submissions";

const OBJECT_ID = /[0-9a-f]{24}/u;
const LEGACY_SENDER = /[`"']Titan\.TF Support/u;

describe("notification copy", () => {
	test("workshop submissions are named by title, legacy number only when imported", () => {
		expect(workshopLabel({ legacyId: null, title: "Cool map" })).toBe(
			'Your workshop submission "Cool map"'
		);
		expect(workshopLabel({ legacyId: 812, title: "Old map" })).toBe(
			'Workshop #812 "Old map"'
		);
		expect(workshopLabel({ title: "x" })).not.toMatch(OBJECT_ID);
	});

	test("forum quotes are cut with one ellipsis", () => {
		const long = "word ".repeat(40);
		const cut = quote(long, 20);
		expect(cut.length).toBeLessThanOrEqual(20);
		expect(cut.endsWith("…")).toBe(true);
		expect(cut).not.toContain("..");
		expect(quote("short", 20)).toBe("short");
	});

	test("player contract notifications: no ids, no em dashes, money in dollars", () => {
		const events: PlayerContractEvent[] = [
			{ kind: "approved" },
			{ kind: "rejected", reason: "Not a real objective", refundCents: 6600 },
			{ kind: "expired", refundCents: 6600 },
			{ kind: "takenDown", reason: "Abusive name.", refundCents: 4000 },
			{ cents: 2000, completer: "Medic Main", kind: "completed" },
			{ kind: "settled", refundCents: 0 },
			{ kind: "settled", refundCents: 1500 },
			{ kind: "runClosed" },
		];
		for (const event of events) {
			const copy = playerContractCopy("Rocket Practice", event);
			expect(copy.message).not.toMatch(OBJECT_ID);
			expect(copy.message).not.toContain("—");
			expect(copy.message).not.toContain("..");
			expect(copy.message).toContain('"Rocket Practice"');
			expect(copy.title.length).toBeGreaterThan(0);
		}
		expect(
			playerContractCopy("Rocket Practice", {
				cents: 2000,
				completer: "Medic Main",
				kind: "completed",
			}).message
		).toBe(
			'Medic Main completed your job "Rocket Practice" and was paid $20.00 from its escrow.'
		);
	});

	test("the support sender carries the current brand", () => {
		expect(SUPPORT_SENDER).toBe("Hype Support");
	});

	test("no service writes the legacy 'Titan.TF Support' sender into copy", () => {
		const root = import.meta.dir;
		const offenders: string[] = [];
		const walk = (dir: string) => {
			for (const name of readdirSync(dir)) {
				const path = join(dir, name);
				if (statSync(path).isDirectory()) {
					walk(path);
				} else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) {
					for (const line of readFileSync(path, "utf8").split("\n")) {
						// Code before any trailing comment (comments cite legacy names).
						const code = (line.split(" // ")[0] ?? "").trim();
						if (
							!(
								code.startsWith("//") ||
								code.startsWith("*") ||
								code.startsWith("/*")
							) &&
							LEGACY_SENDER.test(code)
						) {
							offenders.push(`${path.slice(root.length + 1)}: ${code}`);
						}
					}
				}
			}
		};
		walk(root);
		expect(offenders).toEqual([]);
	});
});
