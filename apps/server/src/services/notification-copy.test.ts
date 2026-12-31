/// <reference types="bun" />
// Notification copy (ux sweep): no raw ObjectIds, a single "…" for cut
// quotes, and the current brand in staff/system messages.

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { SUPPORT_SENDER } from "../lib/site";
import { quote } from "./forum/notify";
import {
	type PlayerContractEvent,
	playerContractCopy,
} from "./player-contracts/notify";
import {
	type SponsoredQuestEvent,
	sponsoredQuestCopy,
} from "./sponsored-quests/notify";
import { workshopLabel } from "./workshop/submissions";

const OBJECT_ID = /[0-9a-f]{24}/;
const LEGACY_SENDER = /[`"']Titan\.TF Support/;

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
			{ kind: "settled", refundCents: 0, slotsLeft: 0 },
			{ kind: "settled", refundCents: 0, slotsLeft: 2 },
			{ kind: "settled", refundCents: 1500, slotsLeft: 1 },
			{ kind: "runClosed" },
			{ kind: "autoClosed" },
			{ cents: 2000, items: ["2 Name Tags"], kind: "autoPaid" },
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
			'Medic Main completed your contract "Rocket Practice" and was paid $20.00 from its escrow.'
		);
		expect(
			playerContractCopy("Rocket Practice", {
				cents: 2000,
				items: ["2 Name Tags"],
				kind: "autoPaid",
			}).message
		).toBe(
			'You finished the contract "Rocket Practice" but did not turn it in for 30 days, so its reward was paid to you by itself: $20.00 and 2 Name Tags.'
		);
	});

	test("an ended player contract says every slot was paid only when it was", () => {
		const copy = (event: PlayerContractEvent) =>
			playerContractCopy("Rocket Practice", event).message;
		expect(copy({ kind: "settled", refundCents: 0, slotsLeft: 0 })).toBe(
			'Your contract "Rocket Practice" has ended. Every slot was paid out.'
		);
		// Staff give catalogue items: nothing was held, so nothing goes back.
		expect(copy({ kind: "settled", refundCents: 0, slotsLeft: 2 })).toBe(
			'Your contract "Rocket Practice" has ended. Not every slot was used.'
		);
		expect(copy({ kind: "settled", refundCents: 1500, slotsLeft: 1 })).toBe(
			'Your contract "Rocket Practice" has ended. The unpaid $15.00 went back to you.'
		);
		expect(copy({ kind: "takenDown", reason: "Broken", refundCents: 0 })).toBe(
			'Staff took down your contract "Rocket Practice": Broken. The listing fee is kept.'
		);
	});

	test("sponsored quest notifications: the quest and the money, no ids", () => {
		const events: SponsoredQuestEvent[] = [
			{ kind: "approved" },
			{ kind: "rejected", reason: "Not clear", refundCents: 1000 },
			{ kind: "timedOut", refundCents: 1000 },
			{ kind: "takenDown", reason: "Abusive text.", refundCents: 500 },
			{ cents: 500, kind: "paid", sponsor: "My server" },
			{ kind: "ended", paid: 0, refundCents: 1000 },
			{ kind: "ended", paid: 2, refundCents: 0 },
		];
		for (const event of events) {
			const copy = sponsoredQuestCopy("Get 10 kills", event);
			expect(copy.message).not.toMatch(OBJECT_ID);
			expect(copy.message).not.toContain("—");
			expect(copy.message).not.toContain("..");
			expect(copy.message).toContain('"Get 10 kills"');
			expect(copy.title.length).toBeGreaterThan(0);
		}
		expect(
			sponsoredQuestCopy("Get 10 kills", {
				kind: "ended",
				paid: 1,
				refundCents: 500,
			}).message
		).toBe(
			'Your sponsored quest "Get 10 kills" is over. 1 player finished it. You got $5.00 back.'
		);
	});

	test("the support sender carries the current brand", () => {
		expect(SUPPORT_SENDER).toBe("Titan Support");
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
