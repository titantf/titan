// What the server tells a live trade table (#535): silence, time, and things
// that are not true any more. Pure: no database.
import { describe, expect, test } from "bun:test";
import {
	createTrade,
	GONE_GRACE_MS,
	INVITE_TTL_MS,
	type Seat,
	type TradeState,
} from "@hype/contracts/live-trade-rules";
import { mongoose } from "@hype/db";

import {
	isChanged,
	SILENT_AWAY_MS,
	SILENT_MS,
	settled,
	type TableFacts,
	tell,
} from "./live-trade-checks";
import type { TableRow } from "./live-trade-store";

const START = 1_000_000;
const ITEM = "a".repeat(24);

const facts = (extra: Partial<TableFacts> = {}): TableFacts => ({
	balances: { blu: { credits: 500, gems: 5 }, red: { credits: 500, gems: 5 } },
	looks: { [ITEM]: "as it was" },
	missing: new Set(),
	taxPercent: 0,
	...extra,
});

const rowOf = (
	state: TradeState,
	seen: Partial<Record<Seat, number>> = {}
): TableRow => ({
	_id: new mongoose.Types.ObjectId(),
	bluId: new mongoose.Types.ObjectId(),
	createdAt: new Date(START),
	looks: { [ITEM]: "as it was" },
	messages: [],
	open: true,
	redId: new mongoose.Types.ObjectId(),
	rev: 1,
	seatedIds: [],
	seen: {
		blu: new Date(seen.blu ?? START),
		red: new Date(seen.red ?? START),
	},
	state,
	taxPercent: 0,
});

const openTable = (red: Partial<TradeState["sides"]["red"]> = {}) => {
	const state = tell(
		createTrade(START),
		{ seat: "blu", type: "accept" },
		START
	);
	return {
		...state,
		sides: { ...state.sides, red: { ...state.sides.red, ...red } },
	};
};

describe("an invite", () => {
	test("waits while the inviter's page reports, whatever the other does", () => {
		const row = rowOf(createTrade(START), { red: START + SILENT_MS });
		const next = settled(row, START + SILENT_MS + 1, null);
		expect(next.state).toBe(row.state);
		expect(isChanged(row, next)).toBe(false);
	});

	test("ends when the inviter's page is silent, or after its minute", () => {
		const invite = createTrade(START);
		expect(
			settled(rowOf(invite), START + SILENT_MS, null).state.end?.reason
		).toBe("cancelled");
		const late = START + INVITE_TTL_MS;
		expect(
			settled(rowOf(invite, { red: late }), late, null).state.end?.reason
		).toBe("invite_expired");
	});
});

describe("silence at an open table", () => {
	test("a silent player is gone from the moment their page stopped", () => {
		const at = START + SILENT_MS + 3000;
		const { state } = settled(rowOf(openTable(), { red: at }), at, facts());
		expect(state.sides.blu).toMatchObject({
			goneAt: START + SILENT_MS,
			presence: "gone",
		});
		expect(state.phase).toBe("open");
	});

	test("a page in the background may be silent for longer", () => {
		const row = rowOf(openTable({ presence: "away" }), {
			blu: START + SILENT_AWAY_MS,
		});
		const before = settled(row, START + SILENT_AWAY_MS - 1, facts());
		expect(before.state.sides.red.presence).toBe("away");
		const after = settled(row, START + SILENT_AWAY_MS, facts());
		expect(after.state.sides.red.presence).toBe("gone");
	});

	test("the table ends when nobody came back in time, however late we look", () => {
		const at = START + SILENT_MS + GONE_GRACE_MS + 60_000;
		const { state } = settled(rowOf(openTable()), at, facts());
		expect(state).toMatchObject({ end: { reason: "gone" }, phase: "ended" });
	});
});

describe("things that changed elsewhere", () => {
	test("an item that is gone leaves the table", () => {
		const row = rowOf(openTable({ items: [ITEM] }));
		const { state } = settled(
			row,
			START + 1,
			facts({ missing: new Set([ITEM]) })
		);
		expect(state.sides.red.items).toEqual([]);
		expect(state.events.at(-1)).toMatchObject({ kind: "item_unavailable" });
	});

	test("credits that were spent leave the table", () => {
		const row = rowOf(openTable({ credits: 900 }));
		const { state } = settled(row, START + 1, facts());
		expect(state.sides.red.credits).toBe(0);
	});

	test("an item its owner changed: both look again, and only once", () => {
		const row = rowOf(openTable({ items: [ITEM] }));
		const now = facts({ looks: { [ITEM]: "without paint" } });
		const next = settled(row, START + 1, now);
		expect(next.state.version).toBe(row.state.version + 1);
		expect(next.state.events.at(-1)).toMatchObject({ kind: "item_changed" });
		const later = { ...row, ...next };
		expect(isChanged(later, settled(later, START + 2, now))).toBe(false);
	});

	test("new kills and a little wear are no change, losing them is", () => {
		const row = {
			...rowOf(openTable({ items: [ITEM] })),
			looks: { [ITEM]: "gun.90.100" },
		};
		const seeing = (look: string, from: TableRow = row) =>
			settled(from, START + 1, facts({ looks: { [ITEM]: look } }));
		const played = seeing("gun.95.92");
		expect(played.state).toBe(row.state);
		// The most kills it had, and the wear it came with.
		expect(played.looks).toEqual({ [ITEM]: "gun.95.100" });
		const later = { ...row, ...played };
		expect(isChanged(later, seeing("gun.95.92", later))).toBe(false);
		// Kills moved away, far more worn, another look.
		for (const look of ["gun.94.92", "gun.95.89", "painted.95.92"]) {
			const next = seeing(look, later);
			expect(next.state.version).toBe(row.state.version + 1);
			expect(next.looks).toEqual({ [ITEM]: look });
		}
	});

	test("a new tax clears Ready only when credits or gems are on the table", () => {
		const version = (credits: number) => {
			const row = rowOf(openTable({ credits, items: [ITEM] }));
			const next = settled(row, START + 1, facts({ taxPercent: 5 }));
			expect(next.taxPercent).toBe(5);
			return next.state.version - row.state.version;
		};
		expect(version(0)).toBe(0);
		expect(version(100)).toBeGreaterThan(0);
	});

	test("nothing new: the very same state, so nothing is written", () => {
		const row = rowOf(openTable({ credits: 100, items: [ITEM] }));
		expect(isChanged(row, settled(row, START + 1, facts()))).toBe(false);
	});
});
