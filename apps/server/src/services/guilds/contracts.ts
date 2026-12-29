// Picked guild contracts: officers and the owner pick up to
// GUILD_WEEK_PICKS_MAX contracts a week from the guild contracts (bigger
// goals that are never on the job board, #853; without any, the staff
// contracts players take on /contracts) and may pin one on the HQ. Members'
// runs of a picked contract fill the guild's bar for that week (the counting
// rules are in ./contract-bars; closing a week and last week's results in
// ./contract-weeks). A new week (Monday 00:00 UTC) starts with no picks.

import type {
	GuildContractPool,
	GuildContractWeek as GuildContractWeekDto,
	GuildPickedContract,
	GuildPoolContract,
} from "@hype/contracts/guild-contracts";
import { GUILD_WEEK_PICKS_MAX } from "@hype/contracts/guild-picks-rules";
import { guildCan } from "@hype/contracts/guilds-limits";
import { WEEK_MS, weekStart } from "@hype/contracts/guilds-week";
import {
	ContractModel,
	GuildContractWeekModel,
	mongoose,
	STAFF_CONTRACT_FILTER,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { OwnerPageViewer } from "../../lib/owner-or-root";
import { loadUserCards } from "../core/user-cards";
import {
	contractInfos,
	tasksByOwner,
} from "../game/challenges-contracts/contract-info";
import {
	barsFrom,
	iso,
	pickContent,
	pointsOf,
	rosterOf,
	toDtos,
	type WeekLean,
	weekRow,
} from "./contract-bars";
import { viewerRuns } from "./contract-run-tasks";
import { GuildError } from "./errors";
import { logGuildEvent } from "./events";
import {
	type GuildActor,
	loadGuildByTag,
	type ObjectId,
	oid,
	opts,
	requireRank,
	type Session,
} from "./guards";
import { requireReader } from "./root-access";

/** Contracts the pool lists at most (the staff pool is small; a safe bound). */
const POOL_MAX = 200;

export const notInPool = () =>
	new GuildError(
		404,
		"GUILD_CONTRACT_NOT_IN_POOL",
		"That contract cannot be picked. Reload the list and pick another."
	);
export const alreadyPicked = () =>
	new GuildError(
		409,
		"GUILD_CONTRACT_ALREADY_PICKED",
		"Your guild already picked this contract this week."
	);
export const picksFull = () =>
	new GuildError(
		409,
		"GUILD_CONTRACT_PICKS_FULL",
		`Your guild already picked ${GUILD_WEEK_PICKS_MAX} contracts this week.`
	);
export const notPicked = () =>
	new GuildError(
		404,
		"GUILD_CONTRACT_NOT_PICKED",
		"Your guild did not pick that contract this week."
	);

/* ---------------------------------- reads ---------------------------------- */

/**
 * The running week's picks as `viewerId` sees them. The picks, the roster and
 * the viewer's own runs are read once each and at the same time (#1459).
 */
async function runningPicks(
	week: WeekLean,
	viewerId: string,
	nowMs: number
): Promise<GuildPickedContract[]> {
	if (week.picks.length === 0) {
		return [];
	}
	const untilMs = Math.min(nowMs + 1, week.weekStart.getTime() + WEEK_MS);
	const reading = pickContent(week);
	const counting = async () => {
		const roster = await rosterOf(week.guildId);
		// Only members have points, so these are the cards of the top as well.
		const [cards, raw] = await Promise.all([
			loadUserCards([
				...week.picks.map((p) => p.pickedById),
				...roster.map((m) => m.userId),
			]),
			pointsOf(week, untilMs, undefined, { content: reading, roster }),
		]);
		return { cards, raw, roster };
	};
	const [content, { cards, raw, roster }, runs] = await Promise.all([
		reading,
		counting(),
		viewerRuns(week, viewerId, reading),
	]);
	const contracts = await toDtos(
		week,
		barsFrom(week, raw),
		{ nowMs, raw, roster, viewerId },
		{ cards, content }
	);
	return contracts.map((contract) => ({
		...contract,
		run: runs.get(contract.contractId),
	}));
}

/** GET /:tag/contracts: this week's picks and bars (members, and root). */
export async function guildContractWeek(
	tag: string,
	viewer: OwnerPageViewer,
	nowMs = Date.now()
): Promise<GuildContractWeekDto> {
	const guild = await loadGuildByTag(tag);
	const start = weekStart(nowMs);
	const [rank, week] = await Promise.all([
		requireReader(guild, viewer),
		weekRow(guild._id, start),
	]);
	return {
		canManage: guildCan(rank, "contracts"),
		contracts: week ? await runningPicks(week, viewer.id, nowMs) : [],
		picksMax: GUILD_WEEK_PICKS_MAX,
		weekEnd: iso(start + WEEK_MS),
		weekStart: iso(start),
	};
}

const STAFF_POOL = { enabled: true, ...STAFF_CONTRACT_FILTER };

/** Guild contracts when there are any, else every staff contract. */
async function poolFilter(session?: Session) {
	const own = { ...STAFF_POOL, origin: "guild" as const };
	const found = await ContractModel.findOne(
		own,
		{ _id: 1 },
		session ? opts(session) : {}
	).lean();
	return found ? own : STAFF_POOL;
}

/**
 * The pool: enabled contracts of it with something to do (tasks or a score
 * goal). Rank contracts are left out: they follow each player's own rank,
 * so not every member could take them.
 */
async function poolOf(
	ids: ObjectId[] | null,
	session?: Session
): Promise<GuildPoolContract[]> {
	const rows = await ContractModel.find(
		{
			...(await poolFilter(session)),
			...(ids ? { _id: { $in: ids } } : {}),
		},
		{ _id: 1 },
		session ? opts(session) : {}
	)
		.sort({ _id: 1 })
		.limit(POOL_MAX * 2)
		.lean<{ _id: ObjectId }[]>();
	const found = rows.map((r) => r._id);
	if (found.length === 0) {
		return [];
	}
	const [infos, tasks] = await Promise.all([
		contractInfos(found, session, true),
		tasksByOwner({ contractId: { $in: found }, runId: null }, session),
	]);
	return found
		.flatMap((id): GuildPoolContract[] => {
			const info = infos.get(String(id));
			const list = tasks.get(String(id)) ?? [];
			if (
				!info ||
				info.player ||
				info.category === "class" ||
				(list.length === 0 && info.scoreGoal <= 0)
			) {
				return [];
			}
			return [
				{
					category: info.category,
					contractId: String(id),
					description: info.description,
					name: info.name || "Contract",
					scoreGoal: info.scoreGoal,
					tasks: list.map((t) => t.description ?? "").filter(Boolean),
				},
			];
		})
		.sort((a, b) => a.name.localeCompare(b.name))
		.slice(0, POOL_MAX);
}

/** GET /:tag/contracts/pool: what officers can pick now (officer, owner). */
export async function guildContractPool(
	tag: string,
	viewerId: string,
	nowMs = Date.now()
): Promise<GuildContractPool> {
	const guild = await loadGuildByTag(tag);
	await requireRank(guild, viewerId, "contracts");
	const week = await weekRow(guild._id, weekStart(nowMs));
	const picked = new Set((week?.picks ?? []).map((p) => String(p.contractId)));
	const left = Math.max(0, GUILD_WEEK_PICKS_MAX - picked.size);
	return {
		items:
			left > 0
				? (await poolOf(null)).filter((c) => !picked.has(c.contractId))
				: [],
		picksLeft: left,
	};
}

/* ---------------------------------- writes --------------------------------- */

/** POST /:tag/contracts: pick a contract for this week (officer, owner). */
export async function pickGuildContract(
	actor: GuildActor,
	tag: string,
	contractId: string,
	nowMs = Date.now()
): Promise<GuildContractWeekDto> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		await requireRank(guild, actor.id, "contracts", session);
		if (!mongoose.isObjectIdOrHexString(contractId)) {
			throw notInPool();
		}
		const [entry] = await poolOf([oid(contractId)], session);
		if (!entry) {
			throw notInPool();
		}
		const week = await GuildContractWeekModel.findOneAndUpdate(
			{ guildId: guild._id, weekStart: new Date(weekStart(nowMs)) },
			{
				$setOnInsert: {
					members: Math.max(1, guild.memberCount ?? 1),
					picks: [],
					results: [],
				},
			},
			{ returnDocument: "after", upsert: true, ...opts(session) }
		).lean<WeekLean>();
		if (!week) {
			throw notInPool();
		}
		const cid = oid(contractId);
		// Guarded push: not picked yet and a pick still open, in one write.
		const pushed = await GuildContractWeekModel.updateOne(
			{
				_id: week._id,
				"picks.contractId": { $ne: cid },
				[`picks.${GUILD_WEEK_PICKS_MAX - 1}`]: { $exists: false },
			},
			{
				$push: {
					picks: {
						contractId: cid,
						name: entry.name,
						pickedAt: new Date(nowMs),
						pickedById: oid(actor.id),
					},
				},
			},
			opts(session)
		);
		if (pushed.matchedCount === 0) {
			const ids = week.picks.map((p) => String(p.contractId));
			throw ids.includes(String(cid)) ? alreadyPicked() : picksFull();
		}
		await logGuildEvent(
			guild._id,
			"picked",
			{ contract: entry.name, userId: actor.id },
			session
		);
	});
	return await guildContractWeek(tag, actor, nowMs);
}

/** PUT /:tag/contracts/:contractId/pin: pin or unpin a pick (officer, owner). */
export async function pinGuildContract(
	actor: GuildActor,
	tag: string,
	contractId: string,
	pinned: boolean,
	nowMs = Date.now()
): Promise<GuildContractWeekDto> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		await requireRank(guild, actor.id, "contracts", session);
		if (!mongoose.isObjectIdOrHexString(contractId)) {
			throw notPicked();
		}
		const cid = oid(contractId);
		const filter = {
			guildId: guild._id,
			"picks.contractId": cid,
			weekStart: new Date(weekStart(nowMs)),
		};
		const picked = await GuildContractWeekModel.exists(filter).session(session);
		if (!picked) {
			throw notPicked();
		}
		// Pinning one unpins any other; unpinning one that is not pinned changes nothing.
		await GuildContractWeekModel.updateOne(
			pinned ? filter : { ...filter, pinnedContractId: cid },
			pinned
				? { $set: { pinnedContractId: cid } }
				: { $unset: { pinnedContractId: 1 } },
			opts(session)
		);
	});
	return await guildContractWeek(tag, actor, nowMs);
}
