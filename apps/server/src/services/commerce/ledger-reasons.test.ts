// The wallet history turns a ledger `reason` into a group and a sentence from
// one table (`@hype/contracts/ledger`). This suite checks the table itself
// and scans the server source for the reasons that are written to the ledger:
// one that is missing from the table fails here WITH ITS NAME, so a new reason
// does not silently show up as "Balance change" under "Other".
// No database needed.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import {
	LEDGER_FALLBACK,
	LEDGER_GROUP_LABELS,
	LEDGER_GROUPS,
	LEDGER_REASON_PREFIXES,
	LEDGER_REASONS,
	ledgerGroupOf,
	ledgerRule,
	ledgerSentence,
} from "@hype/contracts/ledger";

import { ADMIN_LEDGER_REASON } from "../admin/balance";

const SRC = join(import.meta.dir, "..", "..");
const TS_FILE = /\.ts$/u;
const TEST_FILE = /(\.test\.ts|test-helpers\.ts|-test-app\.ts)$/u;
/** A namespaced reason: "shop.purchase", "game:store.purchase", "loot:faucet". */
const NAMESPACED = /^[a-z][\w-]*(?:[.:][\w-]+)+$/u;
/** The fixed start of a templated reason: "progression.daily.", "game:", "weekly-". */
const PREFIX_HEAD = /^[a-z][\w-]*(?:[.:][\w-]*)*$/u;
const REASON_KEY = /\breason:\s*/gu;
const STRING = /"([^"\\\n]*)"|'([^'\\\n]*)'|`([^`$\\]*)(\$\{)?/gu;
/** Sentences end without a full stop, and never use an em dash. */
const BAD_SENTENCE = /[.—]$|—/u;

/** `reason:` values that are not ledger reasons (they only look like one). */
const NOT_LEDGER = new Set<string>([
	// Item grant origins of a Chemistry Set (chemistry/sources.ts): no balance
	// moves. `chemistry.purchase` there is also the gems debit, so it stays.
	"chemistry.drop",
	"chemistry.grant",
	// What a staff log line is about (admin/log-undo.ts, admin/staff-access.ts,
	// forum/staff-actions.ts):
	// the `target` after a line that ends in "reason: ...".
	"access:",
	"flag:",
	"reply:",
	"thread:",
]);

/** Files outside services/game that pay through the game reward kernel. */
const KERNEL_CALLERS = new Set<string>([
	"services/challenges/santa-hat-to-pack.ts",
	"services/player-contracts/items.ts",
]);

function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			walk(path, out);
		} else if (TS_FILE.test(name) && !TEST_FILE.test(name)) {
			out.push(path);
		}
	}
	return out;
}

/** The source text of the value after a `reason:` key (up to its `,` or `}`). */
function valueAt(source: string, start: number): string {
	let depth = 0;
	let quote = "";
	for (let i = start; i < source.length && i < start + 400; i += 1) {
		const ch = source[i] as string;
		if (quote) {
			if (ch === "\\") {
				i += 1;
			} else if (ch === quote) {
				quote = "";
			}
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") {
			quote = ch;
		} else if (ch === "(" || ch === "[" || ch === "{") {
			depth += 1;
		} else if (ch === ")" || ch === "]" || ch === "}") {
			if (depth === 0) {
				return source.slice(start, i);
			}
			depth -= 1;
		} else if ((ch === "," || ch === ";") && depth === 0) {
			return source.slice(start, i);
		}
	}
	return source.slice(start, start + 400);
}

interface Found {
	file: string;
	/** A literal reason, or the fixed start of a template (`prefix: true`). */
	prefix: boolean;
	reason: string;
}

/** Every string a `reason:` value can evaluate to, per file. */
function reasonsIn(file: string): Found[] {
	const source = readFileSync(file, "utf8");
	const found: Found[] = [];
	for (const key of source.matchAll(REASON_KEY)) {
		const value = valueAt(source, (key.index ?? 0) + key[0].length);
		for (const m of value.matchAll(STRING)) {
			const literal = m[1] ?? m[2];
			if (literal !== undefined) {
				found.push({ file, prefix: false, reason: literal });
			} else if (m[3] !== undefined) {
				found.push({ file, prefix: m[4] !== undefined, reason: m[3] });
			}
		}
	}
	return found;
}

const rel = (file: string) => relative(SRC, file).replaceAll("\\", "/");

/**
 * The ledger reason a source string stands for. Rewards granted through the
 * game reward kernel are written as `game:<reason>` (services/game/core/
 * rewards.ts), so a bare reason in the game services, or in another file that
 * pays through that kernel, gets that prefix.
 */
function ledgerReasonOf(found: Found): string | null {
	const { reason } = found;
	const file = rel(found.file);
	const game = file.startsWith("services/game/") || KERNEL_CALLERS.has(file);
	if (found.prefix) {
		// `progression.daily.${task}` → check the family with a sample tail.
		// A sentence such as `Rejected: ${why}` is no reason name.
		if (!PREFIX_HEAD.test(reason) || NOT_LEDGER.has(reason)) {
			return null;
		}
		const head =
			game && !reason.startsWith("game:") ? `game:${reason}` : reason;
		return `${head}x`;
	}
	if (!NAMESPACED.test(reason) || NOT_LEDGER.has(reason)) {
		return null;
	}
	return game && !reason.startsWith("game:") ? `game:${reason}` : reason;
}

describe("the reason table", () => {
	test("every reason has a group that exists and a sentence", () => {
		const rules = [
			...Object.entries(LEDGER_REASONS),
			...LEDGER_REASON_PREFIXES.map(([p, r]) => [p, r] as const),
			["(fallback)", LEDGER_FALLBACK] as const,
		];
		expect(rules.length).toBeGreaterThan(40);
		for (const [reason, rule] of rules) {
			expect(LEDGER_GROUPS, reason).toContain(rule.group);
			expect(rule.text.length, reason).toBeGreaterThan(3);
			expect(BAD_SENTENCE.test(rule.text), reason).toBe(false);
			if (rule.out !== undefined) {
				expect(rule.out.length, reason).toBeGreaterThan(3);
				expect(BAD_SENTENCE.test(rule.out), reason).toBe(false);
			}
		}
		for (const group of LEDGER_GROUPS) {
			expect(LEDGER_GROUP_LABELS[group].length).toBeGreaterThan(0);
		}
	});

	test("the groups the brief names all exist", () => {
		const groups: string[] = [...LEDGER_GROUPS].sort();
		expect(groups).toEqual(
			[
				"casino",
				"exchange",
				"gifts",
				"market",
				"other",
				"rewards",
				"shop",
				"staff",
				"trades",
			].sort()
		);
	});

	test("sentences follow the sign of the entry", () => {
		expect(ledgerSentence("market.listing.buy", 500)).toBe(
			"Sold an item on the market"
		);
		expect(ledgerSentence("market.listing.buy", -500)).toBe(
			"Bought an item on the market"
		);
		expect(ledgerSentence("casino.lottery.tickets", -1)).toBe("Lottery ticket");
		expect(ledgerSentence("progression.daily.visit", 5)).toBe("Daily reward");
		// Not written under a `reason:` key, so the scan below cannot see them:
		// trades.ts builds its two reasons in a list, staff use a constant.
		expect(ledgerRule("trade.give")).toMatchObject({
			group: "trades",
			known: true,
		});
		expect(ledgerRule("trade.receive")).toMatchObject({
			group: "trades",
			known: true,
		});
		expect(ledgerRule(ADMIN_LEDGER_REASON)).toMatchObject({
			group: "staff",
			known: true,
		});
	});

	test("prefix families: the more specific one wins", () => {
		expect(ledgerGroupOf("game:casino.duel.accept")).toBe("casino");
		expect(ledgerGroupOf("game:loot:xpBadge")).toBe("rewards");
		expect(ledgerGroupOf("game:somethingNew")).toBe("rewards");
		expect(ledgerGroupOf("game:store.purchase")).toBe("shop");
		// A more specific family must come before a wider one that contains it.
		LEDGER_REASON_PREFIXES.forEach(([prefix], index) => {
			for (const [earlier] of LEDGER_REASON_PREFIXES.slice(0, index)) {
				expect(prefix.startsWith(earlier), `${earlier} hides ${prefix}`).toBe(
					false
				);
			}
		});
	});

	test("a reward paid on the website reads the same as in game", () => {
		for (const reason of [
			"challenges.completed",
			"challenges.setCompleted",
			"contracts.abandon",
			"contracts.turnIn",
			"quests.completed",
		]) {
			expect(ledgerRule(`site:${reason}`), reason).toMatchObject({
				group: "rewards",
				known: true,
				text: ledgerRule(`game:${reason}`).text,
			});
		}
		expect(ledgerSentence("site:contracts.turnIn", 5)).toBe(
			"Contract turned in"
		);
		expect(ledgerSentence("site:tournament.reward", 5)).toBe(
			"Tournament reward"
		);
	});

	test("an unknown reason falls back to a neutral sentence under Other", () => {
		const rule = ledgerRule("brand.new.reason");
		expect(rule.known).toBe(false);
		expect(rule.group).toBe("other");
		expect(ledgerSentence("brand.new.reason", -5)).toBe("Balance change");
		expect(ledgerSentence("", 5)).toBe("Balance change");
	});
});

describe("reasons written by the server", () => {
	const files = [
		...walk(join(SRC, "services")),
		...walk(join(SRC, "routes")),
		...walk(join(SRC, "jobs")),
	];
	const found = files.flatMap(reasonsIn);

	test("the scan sees the wallet call sites", () => {
		const seen = new Set(found.map((f) => f.reason));
		for (const reason of [
			"shop.purchase",
			"market.listing.buy",
			"exchange.sell",
			"casino.lottery.tickets",
			"referral.referrer",
			"coupon.redeem",
		]) {
			expect(seen, reason).toContain(reason);
		}
		expect(
			found.some((f) => f.prefix && f.reason === "progression.daily.")
		).toBe(true);
	});

	test("every one of them is in the table (add a line for a new reason)", () => {
		const unknown = new Map<string, string>();
		for (const item of found) {
			const reason = ledgerReasonOf(item);
			if (reason && !ledgerRule(reason).known) {
				unknown.set(item.reason, rel(item.file));
			}
		}
		// Each entry: a reason without a sentence → the file that writes it.
		// Fix: add it to LEDGER_REASONS in packages/contracts/src/ledger.ts, or to
		// NOT_LEDGER above when it is not a wallet reason at all.
		expect(Object.fromEntries(unknown)).toEqual({});
	});
});
