// Role titles (#945): the titles a role brings follow the role. Admin or Mod
// (`user.role`; the owner wears Admin, as on the site), Titan+
// (`Profile.plusUntil`), Contributor (a linked GitHub account with a merged
// contribution), Sponsor (./role-sources.ts), the admin XP
// rank (./admin-rank-titles.ts), the contributor level
// (./contributor-level-titles.ts), the donor level (./donor-level-titles.ts)
// and Hero, YouTube and Twitch (./role-levels.ts) are granted and taken back
// through grants.ts. Nothing here equips a title: players choose to wear one.
//
// - syncRoleTitlesSoon (./role-sync-soon.ts) runs `syncRoleTitlesOf` after the
//   write that changes a role: staff console, role grant sync, Titan+ start
//   and end, the contributor sync, the GitHub webhook and unlink, a level
//   staff set, and an admin XP change that changes the rank.
// - The `titles-role-sync` job (jobs/pkg-core.ts) runs `runRoleTitleSync`
//   every 15 minutes: every player at once, for roles that start or end
//   without an event (Titan+ running out, a lapsed staff grant, a
//   sponsorship whose order ran out). The same run moves the board
//   title items (./board-items.ts).
// - The job's first complete run is the one-time backfill: silent grants to
//   everyone who already holds a role, then a `data_migrations` marker. Until
//   the marker exists the per-player sync does nothing, so nobody is told
//   "New title" for a role they had all along. The admin rank titles came
//   later and have their own marker (ADMIN_RANK_TITLE_BACKFILL_ID): until it
//   exists the job grants them silently and the per-player sync skips them.
//   The donor and contributor level titles likewise
//   (DONOR_LEVEL_TITLE_BACKFILL_ID, CONTRIBUTOR_LEVEL_TITLE_BACKFILL_ID).
//
// Only grants this file made (source "role-sync" or "backfill") are taken
// back; a grant from anywhere else stays with its maker. The exception is a
// retired title (RETIRED_TITLE_KEYS): every open grant of it goes, whoever
// made it. Event host is one (#836): it is no title, but a role shown over
// the host's head in game only while their event runs on its server (the
// `eventhosts` server section, services/game/server-admin/event-hosts.ts).
import { highestRole, staffRoleQuery } from "@hype/auth";
import {
	CONTRIBUTOR_NAME,
	CONTRIBUTOR_TAG_COLOR,
} from "@hype/contracts/linked-accounts";
import { ROLE_MARKS } from "@hype/contracts/role-marks";
import { TITLE_TONE_HEX } from "@hype/contracts/titles-catalog";
import {
	AccountModel,
	mongoose,
	ProfileModel,
	TitleGrantModel,
	UserModel,
} from "@hype/db";

import { logEvent } from "../../lib/request-log";
import {
	ADMIN_RANK_TITLE_BACKFILL_ID,
	ADMIN_RANK_TITLE_DEFINITIONS,
	ADMIN_RANK_TITLE_KEYS,
	adminRankHolders,
} from "./admin-rank-titles";
import { type BoardTitleSyncResult, runBoardTitleSync } from "./board-items";
import {
	CONTRIBUTOR_LEVEL_TITLE_BACKFILL_ID,
	CONTRIBUTOR_LEVEL_TITLE_DEFINITIONS,
	CONTRIBUTOR_LEVEL_TITLE_KEYS,
	contributorLevelHolders,
} from "./contributor-level-titles";
import {
	DONOR_LEVEL_TITLE_BACKFILL_ID,
	DONOR_LEVEL_TITLE_DEFINITIONS,
	DONOR_LEVEL_TITLE_KEYS,
	donorLevelHolders,
} from "./donor-level-titles";
import {
	ensureGrant,
	ensureTitleDefinition,
	revokeGrant,
	type TitleDefinitionInput,
} from "./grants";
import {
	TITLE_LEVEL_DEFINITIONS,
	TITLE_LEVEL_ROLES,
	titleRoleHolders,
} from "./role-levels";
import { sponsorIds } from "./role-sources";
import { hasMarker, writeMarker } from "./title-markers";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

const oid = (id: Id): ObjectId =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

/** The titles this file grants and takes back. */
export const SYNCED_TITLE_KEYS = [
	"role.admin",
	"role.mod",
	"plus",
	"contributor",
	"event.host",
	"sponsor",
	...ADMIN_RANK_TITLE_KEYS,
	...CONTRIBUTOR_LEVEL_TITLE_KEYS,
	...DONOR_LEVEL_TITLE_KEYS,
	...TITLE_LEVEL_ROLES,
] as const;
export type SyncedTitleKey = (typeof SYNCED_TITLE_KEYS)[number];

/**
 * Synced keys nobody should hold any more: never granted, and every open
 * grant is taken back whatever its source. Event host (#836) is a role over
 * the head while the host's event runs, not a title.
 */
export const RETIRED_TITLE_KEYS: readonly string[] = ["event.host"];

/** `TitleGrant.source` of a grant made after the backfill. */
export const ROLE_SYNC_SOURCE = "role-sync";
/** `TitleGrant.source` of a silent grant of the one-time backfill. */
export const BACKFILL_SOURCE = "backfill";
const OWN_SOURCES: readonly string[] = [ROLE_SYNC_SOURCE, BACKFILL_SOURCE];

/** `data_migrations` marker written when the backfill has run in full. */
export const ROLE_TITLE_BACKFILL_ID = "titles-role-backfill";

/**
 * The title items of the site's fixed keys, named and coloured as the site
 * already shows them: the role marks next to a name (contracts/role-marks.ts)
 * and the Contributor chat tag worn in game (contracts/linked-accounts.ts).
 * Sponsor has no look yet: a title tone. The admin ranks, donor levels, Hero,
 * YouTube and Twitch take their badge's colour. No Event host item (#836).
 */
export const ROLE_TITLE_DEFINITIONS: readonly TitleDefinitionInput[] = [
	{
		color: ROLE_MARKS.admin.color,
		key: "role.admin",
		text: ROLE_MARKS.admin.label,
	},
	{ color: ROLE_MARKS.mod.color, key: "role.mod", text: ROLE_MARKS.mod.label },
	{ color: ROLE_MARKS.plus.color, key: "plus", text: ROLE_MARKS.plus.label },
	{ color: CONTRIBUTOR_TAG_COLOR, key: "contributor", text: CONTRIBUTOR_NAME },
	{ color: TITLE_TONE_HEX.red, key: "sponsor", text: "Sponsor" },
	...ADMIN_RANK_TITLE_DEFINITIONS,
	...CONTRIBUTOR_LEVEL_TITLE_DEFINITIONS,
	...DONOR_LEVEL_TITLE_DEFINITIONS,
	...TITLE_LEVEL_DEFINITIONS,
];

/** Make the title items of ROLE_TITLE_DEFINITIONS that do not exist yet. */
export async function ensureRoleTitleDefinitions(): Promise<void> {
	for (const def of ROLE_TITLE_DEFINITIONS) {
		// biome-ignore lint/performance/noAwaitInLoops: a dozen items, made once
		await ensureTitleDefinition(def);
	}
}

/** The staff title of a stored `user.role`: root and admin wear Admin. */
export function staffTitleKey(
	role: string | null | undefined
): SyncedTitleKey | null {
	const best = highestRole(role);
	if (best === "root" || best === "admin") {
		return "role.admin";
	}
	return best === "mod" ? "role.mod" : null;
}

export interface RoleTitleSyncResult {
	/** Grant or revoke that threw (logged; the next run tries again). */
	failed: number;
	granted: number;
	/** Grants skipped because the title item does not exist. */
	missing: number;
	/** Players whose titles were compared. */
	players: number;
	revoked: number;
}

type Wanted = Map<string, Set<string>>;

function want(map: Wanted, userId: ObjectId, key: SyncedTitleKey): void {
	const id = String(userId);
	const keys = map.get(id) ?? new Set<string>();
	keys.add(key);
	map.set(id, keys);
}

type Holder = readonly [ObjectId, SyncedTitleKey];

/** Each role holder with the title the role brings (profile not checked). */
async function roleHolders(now: Date, only?: ObjectId[]): Promise<Holder[]> {
	const users = only ? { _id: { $in: only } } : {};
	const owners = only ? { userId: { $in: only } } : {};
	const [staff, plus, contributors, sponsors, ranks, levels, donors, made] =
		await Promise.all([
			UserModel.find({ role: staffRoleQuery(), ...users }, { role: 1 }).lean<
				{ _id: ObjectId; role?: string | null }[]
			>(),
			ProfileModel.find(
				{ plusUntil: { $gt: now }, ...owners },
				{ userId: 1 }
			).lean<{ userId: ObjectId }[]>(),
			AccountModel.find(
				{
					"contributions.0": { $exists: true },
					providerId: "github",
					...owners,
				},
				{ userId: 1 }
			).lean<{ userId: ObjectId }[]>(),
			sponsorIds(now, only),
			adminRankHolders(only),
			contributorLevelHolders(only),
			donorLevelHolders(only),
			titleRoleHolders(only),
		]);
	return [
		...staff.flatMap((user): Holder[] => {
			const key = staffTitleKey(user.role);
			return key ? [[user._id, key]] : [];
		}),
		...plus.map((p): Holder => [p.userId, "plus"]),
		...contributors.map((a): Holder => [a.userId, "contributor"]),
		...sponsors.map((id): Holder => [id, "sponsor"]),
		...ranks,
		...levels,
		...donors,
		...made,
	];
}

/** Who should hold which synced title now (players with a profile only). */
async function wantedTitles(now: Date, only?: ObjectId[]): Promise<Wanted> {
	const holders = await roleHolders(now, only);
	// A title is an inventory copy, which needs a profile.
	const profiles = await ProfileModel.find(
		{ userId: { $in: holders.map(([id]) => id) } },
		{ userId: 1 }
	).lean<{ userId: ObjectId }[]>();
	const hasProfile = new Set(profiles.map((p) => String(p.userId)));
	const map: Wanted = new Map();
	for (const [userId, key] of holders) {
		if (hasProfile.has(String(userId))) {
			want(map, userId, key);
		}
	}
	return map;
}

interface HeldGrant {
	key: string;
	source: string;
	userId: ObjectId;
}

interface Change {
	key: string;
	op: "grant" | "revoke";
	userId: ObjectId;
}

/** The grants and revokes that make the held titles match `wanted`. */
function changesFor(wanted: Wanted, held: HeldGrant[]): Change[] {
	const holding = new Set(held.map((g) => `${String(g.userId)}:${g.key}`));
	const changes: Change[] = [];
	for (const [userId, keys] of wanted) {
		for (const key of keys) {
			if (!holding.has(`${userId}:${key}`)) {
				changes.push({ key, op: "grant", userId: oid(userId) });
			}
		}
	}
	for (const grant of held) {
		const keep = wanted.get(String(grant.userId))?.has(grant.key);
		const retired = RETIRED_TITLE_KEYS.includes(grant.key);
		if (!keep && (retired || OWN_SOURCES.includes(grant.source))) {
			changes.push({ key: grant.key, op: "revoke", userId: grant.userId });
		}
	}
	return changes;
}

export interface ReconcileOptions {
	/**
	 * Keys whose own backfill runs now: granted silently with source
	 * "backfill", whatever `silent` and `source` say.
	 */
	backfillKeys?: readonly string[];
	now?: Date;
	signal?: AbortSignal;
	/** Grant without a notification (the backfill). */
	silent?: boolean;
	/** Keys left alone: neither granted nor taken back. */
	skipKeys?: readonly string[];
	/** `TitleGrant.source` of new grants. Default "role-sync". */
	source?: string;
	/** Only these players; every player when absent. */
	userIds?: Id[];
}

/**
 * Grant the synced titles players should hold and take back the ones they
 * no longer should. One grant or revoke at a time, each in its own
 * transaction; a failure is logged and counted, and the rest carry on.
 */
export async function reconcileRoleTitles(
	options: ReconcileOptions = {}
): Promise<RoleTitleSyncResult> {
	const now = options.now ?? new Date();
	const only = options.userIds?.map(oid);
	const [wanted, held] = await Promise.all([
		wantedTitles(now, only),
		TitleGrantModel.find(
			{
				key: { $in: [...SYNCED_TITLE_KEYS] },
				removedAt: { $type: "null" },
				...(only ? { userId: { $in: only } } : {}),
			},
			{ key: 1, source: 1, userId: 1 }
		).lean<HeldGrant[]>(),
	]);
	const players = new Set([
		...wanted.keys(),
		...held.map((g) => String(g.userId)),
	]);
	const result: RoleTitleSyncResult = {
		failed: 0,
		granted: 0,
		missing: 0,
		players: players.size,
		revoked: 0,
	};
	const skip = new Set(options.skipKeys);
	const changes = changesFor(wanted, held).filter((c) => !skip.has(c.key));
	for (const change of changes) {
		if (options.signal?.aborted) {
			break;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction at a time, honouring the abort signal
			await applyChange(change, options, result);
		} catch (error) {
			result.failed += 1;
			logEvent(
				"warn",
				{
					action: "titles.role_sync_failed",
					key: change.key,
					op: change.op,
					userId: String(change.userId),
				},
				error
			);
		}
	}
	return result;
}

async function applyChange(
	change: Change,
	options: ReconcileOptions,
	result: RoleTitleSyncResult
): Promise<void> {
	if (change.op === "revoke") {
		if (await revokeGrant({ key: change.key, userId: change.userId })) {
			result.revoked += 1;
		}
		return;
	}
	const backfill = options.backfillKeys?.includes(change.key) ?? false;
	const grant = await ensureGrant({
		key: change.key,
		silent: backfill || (options.silent ?? false),
		source: backfill ? BACKFILL_SOURCE : (options.source ?? ROLE_SYNC_SOURCE),
		userId: change.userId,
	});
	if (grant.status === "granted") {
		result.granted += 1;
	} else if (grant.status === "missing") {
		result.missing += 1;
	}
}

/** Whether the one-time backfill has run in full. */
export const roleTitlesBackfilled = (): Promise<boolean> =>
	hasMarker(ROLE_TITLE_BACKFILL_ID);

/** Whether the admin rank titles' one-time backfill has run in full. */
export const adminRankTitlesBackfilled = (): Promise<boolean> =>
	hasMarker(ADMIN_RANK_TITLE_BACKFILL_ID);

/** Whether the donor level titles' one-time backfill has run in full. */
export const donorLevelTitlesBackfilled = (): Promise<boolean> =>
	hasMarker(DONOR_LEVEL_TITLE_BACKFILL_ID);

/** Whether the contributor level titles' one-time backfill has run in full. */
export const contributorLevelTitlesBackfilled = (): Promise<boolean> =>
	hasMarker(CONTRIBUTOR_LEVEL_TITLE_BACKFILL_ID);

/**
 * One player's synced titles, right after a role change. Does nothing (null)
 * before the backfill has run: the backfill grants those titles silently.
 * Leaves the admin rank, contributor level and donor level titles alone
 * until their own backfills have run.
 */
export async function syncRoleTitlesOf(
	userId: Id,
	now = new Date()
): Promise<RoleTitleSyncResult | null> {
	const [roles, ranks, levels, donors] = await Promise.all([
		roleTitlesBackfilled(),
		adminRankTitlesBackfilled(),
		contributorLevelTitlesBackfilled(),
		donorLevelTitlesBackfilled(),
	]);
	if (!roles) {
		return null;
	}
	return await reconcileRoleTitles({
		now,
		skipKeys: [
			...(ranks ? [] : ADMIN_RANK_TITLE_KEYS),
			...(levels ? [] : CONTRIBUTOR_LEVEL_TITLE_KEYS),
			...(donors ? [] : DONOR_LEVEL_TITLE_KEYS),
		],
		userIds: [userId],
	});
}

/**
 * The job's run: make the title items, then sync every player. The first
 * run is the backfill (silent, source "backfill"); once it got through
 * without being stopped the marker is written and later runs notify. The
 * admin rank titles' first run is their own backfill (`rankBackfill`), and
 * so is the donor level titles' (`donorBackfill`: past donors get their
 * level's title silently, with no "New title" notice) and the contributor
 * level titles' (`contributorBackfill`). Then
 * the board title items move to their holders (./board-items.ts, its own
 * backfill and marker); `failed` counts both.
 */
export async function runRoleTitleSync({
	now = new Date(),
	signal,
}: {
	now?: Date;
	signal?: AbortSignal;
} = {}): Promise<
	RoleTitleSyncResult & {
		backfill: boolean;
		board: BoardTitleSyncResult;
		contributorBackfill: boolean;
		donorBackfill: boolean;
		rankBackfill: boolean;
	}
> {
	await ensureRoleTitleDefinitions();
	const [roles, ranks, levels, donors] = await Promise.all([
		roleTitlesBackfilled(),
		adminRankTitlesBackfilled(),
		contributorLevelTitlesBackfilled(),
		donorLevelTitlesBackfilled(),
	]);
	const backfill = !roles;
	const rankBackfill = !ranks;
	const contributorBackfill = !levels;
	const donorBackfill = !donors;
	const result = await reconcileRoleTitles({
		backfillKeys: [
			...(rankBackfill ? ADMIN_RANK_TITLE_KEYS : []),
			...(contributorBackfill
				? ["contributor", ...CONTRIBUTOR_LEVEL_TITLE_KEYS]
				: []),
			...(donorBackfill ? DONOR_LEVEL_TITLE_KEYS : []),
		],
		now,
		signal,
		silent: backfill,
		source: backfill ? BACKFILL_SOURCE : ROLE_SYNC_SOURCE,
	});
	if (!signal?.aborted) {
		if (backfill) {
			await writeMarker(ROLE_TITLE_BACKFILL_ID, result.granted);
		}
		if (rankBackfill) {
			await writeMarker(ADMIN_RANK_TITLE_BACKFILL_ID, result.granted);
		}
		if (contributorBackfill) {
			await writeMarker(CONTRIBUTOR_LEVEL_TITLE_BACKFILL_ID, result.granted);
		}
		if (donorBackfill) {
			await writeMarker(DONOR_LEVEL_TITLE_BACKFILL_ID, result.granted);
		}
	}
	const board = await runBoardTitleSync({ now, signal });
	return {
		...result,
		backfill,
		board,
		contributorBackfill,
		donorBackfill,
		failed: result.failed + board.failed,
		rankBackfill,
	};
}
