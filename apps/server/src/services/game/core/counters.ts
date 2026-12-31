// `counters.delta` (ARCHITECTURE.md §6): flushed hot counters of one player.
// Entries are grouped by prefix and handed to the registered prefix handlers
// inside the event transaction. Deltas are `$inc`-style (commutative), so
// out-of-order batches are fine; exactly-once comes from the event id.
// Over-limit deltas are clamped (§9.3 item 5), unknown keys are ignored, and
// the event is still `applied` (never a retry loop for business reasons).
//
// The plausibility window is never taken from the payload alone: it is
// clamped to the acting session (`startedAt`) and to the session's credit
// cursor (`creditedTo`, persisted in the event transaction), so windows can
// neither reach back before the session nor overlap / replay. The per-key
// allowance is cumulative per session (`perMinute × session seconds + burst −
// already credited`), so many tiny events never multiply the burst.
import { GamePresenceModel } from "@hype/db";
import { catalogue, countersDelta, LIMITS } from "@hype/game-contract";

import { dayLimits, MISSION_XP_KEY } from "./day-limits";
import { refuseIdleCounters } from "./idle-server";
import { type PlayerState, playerStateOf } from "./player-state";
import {
	type CounterEntryInput,
	type CounterWindow,
	type EventCtx,
	getCounterPrefixHandler,
	registerEvent,
} from "./registry";
import { holdSeasonStats, saveSeasonStats } from "./season-report";
import { loadSessionRow } from "./session-row";

interface Cap {
	burst: number;
	perDay: number;
	perMinute: number;
}

/** Plausibility cap of a key: the prefix's, or the XP reason's for `xp:<reason>`. */
export function capFor(
	prefix: string,
	parts: string[]
): Cap | null | "unknown" {
	if (prefix === "xp") {
		const reason = catalogue.xpReasons.get(parts[0] ?? "");
		if (!reason) {
			return "unknown";
		}
		return {
			burst: reason.capPerMinute,
			perDay: reason.capPerDay,
			perMinute: reason.capPerMinute,
		};
	}
	return catalogue.counterPrefixes.get(prefix)?.cap ?? null;
}

/**
 * The key a cap is counted on: the key without its detail parts when the
 * prefix says how many lead (`legend:<id>:<class>:<defindex>:<team>` counts
 * on `legend:<id>`), or the parts the prefix picks (a play code's, whichever
 * legend its key names), so detail never multiplies a cap.
 */
export function capKeyFor(
	prefix: string,
	parts: string[],
	key: string
): string {
	const lead = catalogue.counterPrefixes.get(prefix)?.capParts?.(parts);
	if (typeof lead === "object") {
		return [prefix, ...lead].join(":");
	}
	return lead === undefined || lead >= parts.length
		? key
		: [prefix, ...parts.slice(0, Math.max(0, lead))].join(":");
}

export const utcDay = (d: Date) => d.toISOString().slice(0, 10);

/** Session-bound credit state of a `counters.delta` (see the header). */
export interface CreditWindow {
	/** Amount credited per key so far in this session (before this event). */
	credited: Record<string, number>;
	/** New credit cursor after this event. */
	creditedTo: number;
	/** Clamped window handed to the prefix handlers (unix seconds). */
	from: number;
	/** Seconds since the session started (allowance base). */
	sessionSeconds: number;
	to: number;
}

/** The credit of the acting session, and what its presence row says. */
interface SessionCredit extends CreditWindow {
	presenceId: unknown;
	/** When the session began; null when it is not known. */
	startedAt: Date | null;
}

/**
 * Bound a payload window by the event time, the session start and the
 * session's credit cursor. Pure (exported for tests).
 */
export function boundWindow(input: {
	creditedTo: number | null;
	from: number;
	occurredAt: number;
	startedAt: number | null;
	to: number;
}): {
	creditedTo: number;
	from: number;
	sessionSeconds: number;
	to: number;
} {
	const to = Math.min(input.to, input.occurredAt);
	// Without a known session nothing beyond the burst is credited.
	const started = input.startedAt ?? to;
	const origin =
		input.startedAt === null
			? to
			: input.startedAt - LIMITS.sessionStartSlackSeconds;
	const cursor = Math.max(origin, input.creditedTo ?? origin);
	const from = Math.min(to, Math.max(input.from, cursor));
	return {
		creditedTo: Math.max(to, cursor),
		from: Math.max(0, from),
		sessionSeconds: Math.max(0, Math.max(to, cursor) - started),
		to: Math.max(0, to),
	};
}

async function loadCreditWindow(
	ctx: EventCtx,
	payload: { from: number; to: number }
): Promise<SessionCredit> {
	const presence = await loadSessionRow(ctx);
	const bounded = boundWindow({
		creditedTo: presence?.creditedTo ?? null,
		from: payload.from,
		occurredAt: Math.floor(ctx.occurredAt.getTime() / 1000),
		startedAt: presence
			? Math.floor(presence.startedAt.getTime() / 1000)
			: null,
		to: payload.to,
	});
	return {
		...bounded,
		credited: { ...(presence?.credited ?? {}) },
		presenceId: presence?._id ?? null,
		startedAt: presence?.startedAt ?? null,
	};
}

/**
 * Clamp deltas to the session's cumulative allowance
 * (`perMinute × session seconds + burst − credited`) and to what is left of
 * the per wall-clock-day cap (UTC day of `receivedAt`); updates the day
 * totals (saved with `state`) and the session credit in the event transaction.
 */
async function clampEntries(
	ctx: EventCtx,
	entries: (CounterEntryInput & { prefix: string })[],
	credit: CreditWindow,
	state: PlayerState
): Promise<{
	clamped: string[];
	ignored: string[];
	kept: (CounterEntryInput & { prefix: string })[];
}> {
	const steamId = ctx.steamId as string;
	const day = utcDay(ctx.receivedAt);
	const { daily } = await state.load();
	const totals: Record<string, number> =
		daily.day === day ? { ...(daily.totals ?? {}) } : {};
	const { credited } = credit;
	const clamped: string[] = [];
	const ignored: string[] = [];
	const kept: (CounterEntryInput & { prefix: string })[] = [];
	for (const e of entries) {
		const cap = capFor(e.prefix, e.parts);
		if (cap === "unknown") {
			ignored.push(e.key);
			continue;
		}
		let { delta } = e;
		if (cap) {
			const k = capKeyFor(e.prefix, e.parts, e.key);
			const allowance = Math.floor(
				cap.perMinute * (credit.sessionSeconds / 60) + cap.burst
			);
			const window = Math.max(0, allowance - (credited[k] ?? 0));
			const leftToday = Math.max(0, cap.perDay - (totals[k] ?? 0));
			const allowed = Math.max(0, Math.min(window, leftToday));
			if (delta > allowed) {
				delta = allowed;
				clamped.push(e.key);
			}
			if (delta > 0) {
				totals[k] = (totals[k] ?? 0) + delta;
				credited[k] = (credited[k] ?? 0) + delta;
			}
		}
		if (delta > 0) {
			kept.push({ ...e, delta });
		}
	}
	state.setDaily({ day, totals });
	// The game shows only the mission XP that is paid (#2943).
	if (entries.some((e) => e.key === MISSION_XP_KEY)) {
		const left = dayLimits(totals, ctx.receivedAt);
		ctx.hot(steamId, "limits.missionXpLeft", left.missionXpLeft);
		ctx.hot(steamId, "limits.resetsAt", left.resetsAt);
	}
	return { clamped, ignored, kept };
}

/** `CounterWindow.allow` over the session credit (handler keys are namespaced `h|`). */
function allowFrom(credit: CreditWindow): NonNullable<CounterWindow["allow"]> {
	return (key, delta, perMinute, burst) => {
		const k = `h|${key}`;
		const allowance = Math.floor(
			perMinute * (credit.sessionSeconds / 60) + burst
		);
		const allowed = Math.max(
			0,
			Math.min(Math.floor(delta), allowance - (credit.credited[k] ?? 0))
		);
		if (allowed > 0) {
			credit.credited[k] = (credit.credited[k] ?? 0) + allowed;
		}
		return allowed;
	};
}

type PrefixedEntry = CounterEntryInput & { prefix: string };

/** Merge duplicate keys and drop unknown prefixes, zero and forbidden negative deltas. */
function splitEntries(counters: { delta: number; key: string }[]): {
	entries: PrefixedEntry[];
	ignored: string[];
} {
	const merged = new Map<string, number>();
	for (const { key, delta } of counters) {
		merged.set(key, (merged.get(key) ?? 0) + delta);
	}
	const ignored: string[] = [];
	const entries: PrefixedEntry[] = [];
	for (const [key, delta] of merged) {
		const [prefix = "", ...parts] = key.split(":");
		const def = catalogue.counterPrefixes.get(prefix);
		const usable =
			def !== undefined &&
			getCounterPrefixHandler(prefix) !== undefined &&
			delta !== 0 &&
			(delta > 0 || def.allowNegative);
		if (usable) {
			entries.push({ delta, key, parts, prefix });
		} else {
			ignored.push(key);
		}
	}
	return { entries, ignored };
}

/**
 * Prefixes whose handler may run while the day totals are not saved yet
 * (#4610): `playtime` saves them itself, with what its parts counted, and
 * `amount` uses nothing of the player's state row. All others get them saved
 * first, because what they pay can read and write the same row.
 */
const STATE_CAN_WAIT: ReadonlySet<string> = new Set(["amount", "playtime"]);

/**
 * Hand each prefix's entries to its handler (in prefix order, one transaction).
 * The player's state is saved at the end at the latest.
 */
async function dispatchPrefixes(
	ctx: EventCtx,
	kept: PrefixedEntry[],
	window: CounterWindow & { state: PlayerState }
): Promise<string[]> {
	const byPrefix = new Map<string, CounterEntryInput[]>();
	for (const e of kept) {
		const list = byPrefix.get(e.prefix) ?? [];
		list.push({ delta: e.delta, key: e.key, parts: e.parts });
		byPrefix.set(e.prefix, list);
	}
	const ignored: string[] = [];
	const shared: CounterWindow = {
		...window,
		entriesOf: (prefix) => byPrefix.get(prefix) ?? [],
	};
	for (const [prefix, list] of [...byPrefix].sort(([x], [y]) =>
		x.localeCompare(y)
	)) {
		const handler = getCounterPrefixHandler(prefix);
		if (!STATE_CAN_WAIT.has(prefix)) {
			// biome-ignore lint/performance/noAwaitInLoops: prefix handlers run in order in one transaction
			await window.state.save();
		}
		const began = performance.now();
		const res = handler ? await handler(ctx, list, shared) : undefined;
		ctx.parts?.add(prefix, began);
		ignored.push(...(res?.ignored ?? []));
	}
	await window.state.save();
	return ignored;
}

export function registerCounters(): void {
	registerEvent(countersDelta, async (ctx, payload) => {
		const began = performance.now();
		const { entries, ignored } = splitEntries(payload.counters);
		const { allowed, refused } = refuseIdleCounters(ctx, entries);
		ignored.push(...refused);
		// The window can not extend past the event's own (monotonic, §5.1)
		// time, before the session, or over an already credited window.
		const credit = await loadCreditWindow(ctx, payload);
		const state = playerStateOf(ctx);
		const {
			clamped,
			ignored: unknownKeys,
			kept,
		} = await clampEntries(ctx, allowed, credit, state);
		ignored.push(...unknownKeys);
		ctx.parts?.add("caps", began);
		// What the report adds to the season is one write (#4611).
		holdSeasonStats(ctx);
		ignored.push(
			...(await dispatchPrefixes(ctx, kept, {
				allow: allowFrom(credit),
				from: new Date(credit.from * 1000),
				sessionStartedAt: credit.startedAt,
				state,
				to: new Date(credit.to * 1000),
			}))
		);
		const seasonBegan = performance.now();
		await saveSeasonStats(ctx);
		ctx.parts?.add("season", seasonBegan);
		if (credit.presenceId) {
			await GamePresenceModel.updateOne(
				{ _id: credit.presenceId },
				{
					$set: { credited: credit.credited, creditedTo: credit.creditedTo },
				},
				{ session: ctx.session }
			);
		}
		if (clamped.length > 0) {
			ctx.audit({ clamped: true });
		}
		return { clamped: clamped.sort(), ignored: [...new Set(ignored)].sort() };
	});
}
