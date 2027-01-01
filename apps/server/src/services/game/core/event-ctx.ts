// The handler context of one event transaction attempt (ARCHITECTURE.md §5.3,
// §10.5): `EventCtx` over a fresh `AttemptState` that collects hot values,
// touched sections, notices, audit fields, budget flow and after-commit work,
// and the summary the attempt writes onto its `GameEvent` row.
import type {
	EventEnvelope,
	GameEventDef,
	Notice,
	SectionName,
} from "@hype/game-contract";

import type { BatchState } from "./batch-state";
import type { EventParts } from "./batch-times";
import { type BudgetUsage, budgetMeter } from "./budgets";
import type { EarlyAnswers } from "./early-reads";
import { GameRejection, GameRetry } from "./errors";
import { flatValue, hotOnlySections, isHotPath } from "./hot-values";
import type { EventCtx } from "./registry";
import { createRewardKernel } from "./rewards";
import type {
	BudgetField,
	ClientSession,
	GameProfile,
	GameServerCtx,
	ObjectId,
} from "./types";

/** What one transaction attempt collected (dropped when it aborts). */
export interface AttemptState {
	afterCommit: (() => Promise<void> | void)[];
	extra: Record<string, unknown>;
	hot: Map<string, Record<string, string>>;
	meter: ReturnType<typeof budgetMeter>;
	notices: Notice[];
	touched: Map<string, Set<SectionName>>;
}

export const newAttemptState = (
	server: GameServerCtx,
	usage: BudgetUsage
): AttemptState => ({
	afterCommit: [],
	extra: {},
	hot: new Map(),
	meter: budgetMeter(server, usage),
	notices: [],
	touched: new Map(),
});

export function makeCtx(input: {
	b: BatchState;
	def: GameEventDef;
	early?: EarlyAnswers;
	env: EventEnvelope;
	gameEventId: ObjectId;
	parts?: EventParts;
	profile: GameProfile | null;
	session: ClientSession;
	state: AttemptState;
	usage: BudgetUsage;
}): EventCtx {
	const { b, env, state } = input;
	let ctx: EventCtx | null = null;
	const self = (): EventCtx => ctx as EventCtx;
	ctx = {
		audit(fields) {
			Object.assign(state.extra, fields);
		},
		afterCommit(fn) {
			state.afterCommit.push(fn);
		},
		budget(field: BudgetField, amount: number) {
			state.meter.add(field, amount);
		},
		early: input.early,
		eventId: env.id,
		gameEventId: input.gameEventId,
		hot(steamId, path, value) {
			if (!isHotPath(path)) {
				throw new Error(`ctx.hot: ${path} is not a registered hot path`);
			}
			const values = state.hot.get(steamId) ?? {};
			values[path] = flatValue(value);
			state.hot.set(steamId, values);
		},
		install: b.install,
		leavesLater: (steamId) => (b.leaves?.get(steamId) ?? 0) > env.seq,
		notice(steamId, kind, data) {
			state.notices.push({ data, eventId: env.id, kind, steamId });
		},
		occurredAt: new Date(env.occurredAt * 1000),
		parts: input.parts,
		profile: input.profile,
		receivedAt: b.receivedAt,
		reject(code, message) {
			throw new GameRejection(code, message);
		},
		retry(code, retryAfterMs) {
			throw new GameRetry(code, retryAfterMs);
		},
		rewards: createRewardKernel(self),
		server: b.server,
		session: input.session,
		sessionId: env.sessionId,
		steamId: env.steamId,
		teamReports: b.teamReports,
		touch(steamId, ...sections) {
			const set = state.touched.get(steamId) ?? new Set<SectionName>();
			for (const s of sections) {
				set.add(s);
			}
			state.touched.set(steamId, set);
		},
		type: env.type,
		userId: (input.profile?.userId as ObjectId | undefined) ?? null,
	};
	return ctx;
}

/**
 * The `$set` the attempt's last write puts on its `GameEvent` row: result,
 * duration, audit fields and what it announced (touched / hot-only sections,
 * read back by the rev watcher, and notices for a replay).
 */
export function attemptRecord(
	attempt: AttemptState,
	result: unknown,
	startedAt: number
) {
	const touched = [...attempt.touched].map(([steamId, sections]) => ({
		sections: [...sections].sort(),
		steamId,
	}));
	const hotSections = hotOnlySections(attempt);
	const { clamped, ...extra } = attempt.extra;
	return {
		clamped: clamped ? true : undefined,
		durationMs: Math.round(performance.now() - startedAt),
		extra: Object.keys(extra).length > 0 ? extra : undefined,
		hotSections: hotSections.length > 0 ? hotSections : undefined,
		notices: attempt.notices.length > 0 ? attempt.notices : undefined,
		result,
		touched: touched.length > 0 ? touched : undefined,
	};
}
