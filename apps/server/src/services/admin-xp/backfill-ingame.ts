// Admin XP backfill source for in-game staff actions (#1202, ./backfill.ts):
// kicks, mutes, gags, silences, warnings and their undos, read from the staff
// action log (`ServerLog`), which holds every in-game `LogAction` line: the
// legacy `serverlogs` rows of the old servers and every `admin.log` since.
//
// Why not the `admin.log` game events: they only name the action
// (`payload.action`) since titan-admin learnt it (#1164, 21 Dec 2026), and
// they are kept 400 days, so the first run found almost no in-game work.
// The log line itself always says what happened:
//   "Admin<12><[U:1:123]><>" muted "Player<15><STEAM_0:1:456><>"
// The actor is the row's SteamID64 (legacy rows were imported before most
// staff had an account, so `actorId` is often unset), the target the second
// `%L`. Ban lines are read too: they name the issuer of imported bans that
// carry no `bannedById` (./backfill-moderation.ts collectBans).
//
// No double counting with the live hook (./hooks-comms.ts keys by the game
// event id): a grant at the same instant by the same staff member for the
// same source is that action, so the line is skipped; lines from the last
// 10 minutes are left to the live hook.
import { AdminXpEventModel, type mongoose, ServerLogModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";

import {
	type BackfillCollector,
	type BackfillCtx,
	type BackfillStep,
	grantStep,
	staffIdOf,
} from "./backfill";
import {
	type CommSource,
	commUndoTakesBack,
	latestCommGrant,
	targetKeys,
	type Undone,
	VERBS,
} from "./hooks-comms";
import { takeBackAdminXp } from "./ledger";

type ObjectId = mongoose.Types.ObjectId;

/** Lines this recent are the live hook's (its grant runs after the commit). */
const LIVE_MARGIN_MS = 10 * 60_000;

/** What a staff log line did, when it is one of the counted actions. */
export type LineAction =
	| { kind: "ban" }
	| { kind: "grant"; sources: readonly CommSource[] }
	| { kind: "undo"; sources: readonly Undone[] };

export interface ParsedLine {
	action: LineAction;
	/** The actor's Steam id as the line wrote it (SteamID64), if readable. */
	actorSteamId: string | null;
	/** The target's SteamID64; null for bots and unreadable ids. */
	targetSteamId: string | null;
}

/**
 * `"<name><userid><steamid><team>" <verb> "<name><userid><steamid><team>"`:
 * SourceMod's `%L` twice around a short verb phrase.
 */
const LINE =
	/^"(?:.*?)<\d+><([^<>]*)><[^<>]*>" ([a-z][a-z ]{0,48}?) "(?:.*?)<\d+><([^<>]*)><[^<>]*>"/i;
const UNDO =
	/\bun(?:muted?|gag(?:ged)?|silenced?)\b|\b(?:removed|lifted|ended)\b/i;
const SILENCE = /\b(?:un)?silenced?\b/i;
const MUTE = /\b(?:un)?muted?\b/i;
const GAG = /\b(?:un)?gag(?:ged)?\b/i;
const KICK = /\bkicked\b/i;
const WARN = /\bwarned\b/i;
const BAN = /\bbanned\b/i;

/** The chat restrictions a verb phrase names (a silence is both). */
function commsOf(verb: string): Undone[] {
	if (SILENCE.test(verb)) {
		return ["mute", "gag"];
	}
	const out: Undone[] = [];
	if (MUTE.test(verb)) {
		out.push("mute");
	}
	if (GAG.test(verb)) {
		out.push("gag");
	}
	return out;
}

/** The counted action a verb phrase names, or null. */
export function actionOfVerb(verb: string): LineAction | null {
	const comms = commsOf(verb);
	if (comms.length > 0) {
		return UNDO.test(verb)
			? { kind: "undo", sources: comms }
			: { kind: "grant", sources: comms };
	}
	if (UNDO.test(verb)) {
		return null;
	}
	if (KICK.test(verb)) {
		return { kind: "grant", sources: ["kick"] };
	}
	if (WARN.test(verb)) {
		return { kind: "grant", sources: ["warn"] };
	}
	return BAN.test(verb) ? { kind: "ban" } : null;
}

/** A staff log line's action, actor and target, or null when it is none of the counted ones. */
export function parseStaffLine(message: string): ParsedLine | null {
	const m = LINE.exec(message);
	const verb = m?.[2];
	const action = verb ? actionOfVerb(verb) : null;
	if (!(m && action)) {
		return null;
	}
	return {
		action,
		actorSteamId: tryToSteamId64(m[1]),
		targetSteamId: tryToSteamId64(m[3]),
	};
}

export interface StaffLine extends ParsedLine {
	at: Date;
	id: string;
	/** The current staff member who acted, or null. */
	staffId: string | null;
	where: string;
}

interface LogRow {
	_id: ObjectId;
	actorId?: ObjectId | null;
	createdAt: Date;
	hostname?: string | null;
	message: string;
	steamId?: string | null;
}

/** Cheap prefilter; parseStaffLine decides. */
const PREFILTER =
	'^".*>" [a-z ]{0,48}(mute|gag|silence|kick|warn|ban)[a-z ]{0,48} ".*>"';

const cache = new WeakMap<BackfillCtx, Promise<StaffLine[]>>();

/** Every counted in-game staff log line, oldest first (read once a run). */
export function staffLines(ctx: BackfillCtx): Promise<StaffLine[]> {
	const read = cache.get(ctx) ?? readStaffLines(ctx);
	cache.set(ctx, read);
	return read;
}

async function readStaffLines(ctx: BackfillCtx): Promise<StaffLine[]> {
	const cursor = ServerLogModel.find(
		{
			message: { $options: "i", $regex: PREFILTER },
			...(ctx.since ? { createdAt: { $gte: ctx.since } } : {}),
		},
		{ actorId: 1, createdAt: 1, hostname: 1, message: 1, steamId: 1 }
	)
		.sort({ createdAt: 1 })
		.lean<LogRow>()
		.cursor();
	const out: StaffLine[] = [];
	for await (const row of cursor) {
		const parsed = parseStaffLine(row.message ?? "");
		if (!parsed) {
			continue;
		}
		const actorSteam = row.steamId || parsed.actorSteamId;
		out.push({
			...parsed,
			at: row.createdAt,
			id: String(row._id),
			staffId: staffIdOf(ctx, row.actorId, actorSteam),
			where: row.hostname || "a game server",
		});
	}
	return out;
}

/** A grant, unless the live hook (or an earlier run) paid this action at this instant. */
function lineGrant(line: StaffLine, source: CommSource, steamId: string) {
	const step = grantStep({
		at: line.at,
		reason: `${VERBS[source]} "${steamId}"`,
		source,
		sourceId: `log:${line.id}`,
		target: { steamId },
		userId: line.staffId ?? "",
		where: line.where,
	});
	const run = async () => {
		const paid = await AdminXpEventModel.exists({
			createdAt: line.at,
			kind: "grant",
			source,
			sourceId: { $ne: `log:${line.id}` },
			userId: line.staffId,
		});
		return paid ? { status: "skipped" as const } : await step.run();
	};
	return { ...step, run };
}

/**
 * An undo (unmute, ungag, unsilence): the live rule, once. A rerun finds the
 * take-back it wrote at that instant on that player and stops, so it never
 * reaches for an older grant.
 */
export function undoStep(
	at: Date,
	undoneById: string | null,
	steamId: string,
	sources: readonly Undone[],
	where: string
): BackfillStep {
	const run = async () => {
		const keys = await targetKeys(steamId);
		let userId: string | undefined;
		let taken = 0;
		for (const source of sources) {
			// biome-ignore lint/performance/noAwaitInLoops: two lookups at most, in order
			const done = await AdminXpEventModel.exists({
				createdAt: at,
				kind: "revoke",
				source,
				target: { $in: keys },
			});
			const grant = done ? null : await latestCommGrant(source, at, keys);
			const reason = grant ? commUndoTakesBack(grant, undoneById, at) : null;
			if (grant && reason) {
				const xp = await takeBackAdminXp({
					at,
					backfill: true,
					reason: `${source} ${reason} on ${where}`,
					source,
					sourceId: grant.sourceId,
				});
				if (xp > 0) {
					taken += xp;
					userId = String(grant.userId);
				}
			}
		}
		return userId
			? { status: "written" as const, userId, xp: -taken }
			: { status: "skipped" as const };
	};
	return { at, kind: "revoke", run, source: sources[0] ?? "mute" };
}

/** In-game kicks, mutes, gags, warnings and their undos, from the staff log. */
export const collectInGameActions: BackfillCollector = async (ctx) => {
	const cutoff = ctx.now.getTime() - LIVE_MARGIN_MS;
	const steps: BackfillStep[] = [];
	for (const line of await staffLines(ctx)) {
		const steamId = line.targetSteamId;
		if (!steamId || line.at.getTime() > cutoff) {
			continue;
		}
		if (line.action.kind === "undo") {
			steps.push(
				undoStep(
					line.at,
					line.staffId,
					steamId,
					line.action.sources,
					line.where
				)
			);
		} else if (line.action.kind === "grant" && line.staffId) {
			for (const source of line.action.sources) {
				steps.push(lineGrant(line, source, steamId));
			}
		}
	}
	return steps;
};

/** Bans without a recorded issuer are matched to a ban line this close. */
const BAN_LINE_MS = 15 * 60_000;

/**
 * The staff member whose in-game ban line banned `steamId` closest to `at`
 * (within BAN_LINE_MS): the issuer of imported bans, which keep none.
 */
export function banLineIssuer(lines: StaffLine[]) {
	const byTarget = new Map<string, StaffLine[]>();
	for (const line of lines) {
		if (line.action.kind === "ban" && line.staffId && line.targetSteamId) {
			const list = byTarget.get(line.targetSteamId) ?? [];
			list.push(line);
			byTarget.set(line.targetSteamId, list);
		}
	}
	return (steamId: string, at: Date): StaffLine | null => {
		let best: StaffLine | null = null;
		let gap = BAN_LINE_MS;
		for (const line of byTarget.get(steamId) ?? []) {
			const d = Math.abs(line.at.getTime() - at.getTime());
			if (d <= gap) {
				best = line;
				gap = d;
			}
		}
		return best;
	};
}

export const INGAME_COLLECTORS: readonly BackfillCollector[] = [
	collectInGameActions,
];
