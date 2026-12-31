// Reads of the Player Jobs board: the public board (live jobs, filters and
// sorts), one job's detail (what the viewer may see: money and review notes
// only for the author and staff), the author's own jobs with their stats, and
// the designer's options.
import { gamemodeTracks } from "@hype/contracts/game-modes";
import {
	PLAYER_CONTRACT_LIMITS as L,
	PLAYER_CONTRACT_CLASSES,
	PLAYER_CONTRACT_TEAMS,
	type PlayerContractBoard,
	type PlayerContractBoardQuery,
	type PlayerContractDetail,
	type PlayerContractMine,
	type PlayerContractOptions,
	type PlayerContractSummary,
} from "@hype/contracts/player-contracts";
import {
	ContractRunModel,
	ContractTaskModel,
	mongoose,
	PlayerContractModel,
	PlayerContractPayoutModel,
	ProfileModel,
} from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";

import { knownGamemodes, knownMaps, knownServers } from "./catalog";
import { fundedToday } from "./create";
import { type PlayerContractDoc, toLedger, toSummaries } from "./dto";
import { contractNotFound } from "./errors";
import { takeBlockers } from "./game";
import { authorReasons, standingOf } from "./gates";
import { isTracked, lawOptions } from "./law";
import { payableRunsFilter } from "./slots";
import { isTrustedAuthor } from "./state";

export interface Viewer {
	staff: boolean;
	userId: string;
}

const BOARD_SCAN = 1000;
const OPEN_STATUSES = ["pending", "live"] as const;

const SORTS: Record<
	PlayerContractBoardQuery["sort"],
	(a: PlayerContractSummary, b: PlayerContractSummary) => number
> = {
	ending: (a, b) => (a.endsAt ?? "").localeCompare(b.endsAt ?? ""),
	newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
	// Items have no price here: more of them only breaks a tie.
	reward: (a, b) =>
		b.rewardCents - a.rewardCents ||
		b.itemRewards.length - a.itemRewards.length,
	slots: (a, b) => b.slotsLeft - a.slotsLeft,
};

/**
 * Contract ids with a task of `code`, or that `class` can finish: a bonus for
 * another class is not needed (#5336).
 */
async function taskMatches(
	query: PlayerContractBoardQuery,
	ids: mongoose.Types.ObjectId[]
) {
	if (!(query.code || query.class)) {
		return null;
	}
	const tasks = await ContractTaskModel.find(
		{ contractId: { $in: ids }, runId: null },
		{ contractId: 1, data: 1 }
	).lean();
	const keep = new Set<string>();
	const drop = new Set<string>();
	for (const t of tasks) {
		const data = (t.data ?? {}) as {
			bonus?: boolean;
			classes?: string[];
			code?: string;
		};
		const id = String(t.contractId);
		if (!query.code || data.code === query.code) {
			keep.add(id);
		}
		const classes = data.bonus === true ? [] : (data.classes ?? []);
		if (query.class && classes.length > 0 && !classes.includes(query.class)) {
			drop.add(id);
		}
	}
	return new Set([...keep].filter((id) => !drop.has(id)));
}

export async function playerContractBoard(
	query: PlayerContractBoardQuery,
	now = new Date()
): Promise<PlayerContractBoard> {
	const live = await PlayerContractModel.find({
		endsAt: { $gt: now },
		status: "live",
		...(query.minRewardCents
			? { rewardCents: { $gte: query.minRewardCents } }
			: {}),
	})
		.sort({ publishedAt: -1, _id: -1 })
		.limit(BOARD_SCAN)
		.lean<PlayerContractDoc[]>();
	const matches = await taskMatches(
		query,
		live.map((p) => p.contractId)
	);
	const filtered = matches
		? live.filter((p) => matches.has(String(p.contractId)))
		: live;
	const all = (await toSummaries(filtered, now)).sort(
		(a, b) => SORTS[query.sort](a, b) || b.id.localeCompare(a.id)
	);
	const pages = Math.max(1, Math.ceil(all.length / query.limit));
	const page = Math.min(query.page, pages);
	return {
		items: all.slice((page - 1) * query.limit, page * query.limit),
		page,
		pages,
		total: all.length,
	};
}

const PUBLIC = new Set(["live", "ended"]);

export async function playerContractDetail(
	id: string,
	viewer: Viewer | null,
	now = new Date()
): Promise<PlayerContractDetail> {
	if (!mongoose.isValidObjectId(id)) {
		throw contractNotFound();
	}
	const pc = await PlayerContractModel.findById(id).lean<PlayerContractDoc>();
	const isAuthor = Boolean(
		pc && viewer && String(pc.authorId) === viewer.userId
	);
	const privileged = isAuthor || Boolean(viewer?.staff);
	if (!(pc && (PUBLIC.has(pc.status) || privileged))) {
		throw contractNotFound();
	}
	const [summaries, activeRuns, payouts] = await Promise.all([
		toSummaries([pc], now),
		ContractRunModel.countDocuments(
			payableRunsFilter(pc.contractId, pc.runLimitHours, now)
		),
		PlayerContractPayoutModel.find({ playerContractId: pc._id })
			.sort({ paidAt: -1 })
			.limit(25)
			.lean(),
	]);
	const names = await ProfileModel.find(
		{ userId: { $in: payouts.map((p) => p.completerId) } },
		{ name: 1, userId: 1 }
	).lean();
	const nameBy = new Map(
		names.map((n) => [String(n.userId), n.name || "Player"])
	);
	let eligibility: PlayerContractDetail["eligibility"] = null;
	if (viewer && pc.status === "live") {
		const me = await ProfileModel.findOne(
			{ userId: viewer.userId },
			{ steamId: 1 }
		).lean();
		const blocked = me
			? await takeBlockers(
					pc,
					{
						steamId: me.steamId,
						userId: new mongoose.Types.ObjectId(viewer.userId),
					},
					now
				)
			: { reasons: ["Profile not found."] };
		eligibility = {
			ok: blocked.reasons.length === 0,
			reasons: blocked.reasons,
		};
	}
	const summary = summaries[0] as PlayerContractSummary;
	return {
		...summary,
		activeRuns,
		canCancel:
			isAuthor &&
			(pc.status === "pending" || pc.status === "live") &&
			activeRuns === 0,
		completionsList: payouts.map((p) => ({
			cents: p.cents,
			// Every completion pays the same items.
			itemRewards: (p.itemRewards ?? []).length > 0 ? summary.itemRewards : [],
			name: nameBy.get(String(p.completerId)) ?? "Player",
			paidAt: p.paidAt.toISOString(),
			steamId: p.completerSteamId,
		})),
		eligibility,
		isAuthor,
		ledger: privileged ? toLedger(pc) : null,
		review:
			privileged && pc.review?.reviewedAt
				? {
						reason: pc.review.reason ?? "",
						reviewedAt: pc.review.reviewedAt.toISOString(),
					}
				: null,
	};
}

const sumOf = (field: string) => ({ $sum: { $ifNull: [`$${field}`, 0] } });

/** Totals over every contract of the author, not only the listed ones (#3926). */
async function authorTotals(
	userId: string
): Promise<{ openCount: number; stats: PlayerContractMine["stats"] }> {
	const [row] = await PlayerContractModel.aggregate<{
		completions: number;
		feeCents: number;
		feeRefundedCents: number;
		openCount: number;
		paidCents: number;
		poolCents: number;
		refundedCents: number;
	}>([
		{ $match: { authorId: new mongoose.Types.ObjectId(userId) } },
		{
			$group: {
				_id: null,
				completions: sumOf("completions"),
				feeCents: sumOf("feeCents"),
				feeRefundedCents: sumOf("feeRefundedCents"),
				openCount: {
					$sum: { $cond: [{ $in: ["$status", [...OPEN_STATUSES]] }, 1, 0] },
				},
				paidCents: sumOf("paidCents"),
				poolCents: sumOf("poolCents"),
				refundedCents: sumOf("refundedCents"),
			},
		},
	]);
	return {
		openCount: row?.openCount ?? 0,
		stats: {
			completions: row?.completions ?? 0,
			feesCents: (row?.feeCents ?? 0) - (row?.feeRefundedCents ?? 0),
			fundedCents: row?.poolCents ?? 0,
			paidCents: row?.paidCents ?? 0,
			refundedCents: row?.refundedCents ?? 0,
		},
	};
}

export async function myPlayerContracts(
	userId: string,
	now = new Date()
): Promise<PlayerContractMine> {
	const [pcs, totals, standing, trusted] = await Promise.all([
		PlayerContractModel.find({ authorId: userId })
			.sort({ createdAt: -1, _id: -1 })
			.limit(50)
			.lean<PlayerContractDoc[]>(),
		authorTotals(userId),
		standingOf(userId, now),
		isTrustedAuthor(userId, now),
	]);
	const summaries = await toSummaries(pcs, now);
	const reasons = standing ? authorReasons(standing) : ["Profile not found."];
	return {
		author: {
			eligibility: { ok: reasons.length === 0, reasons },
			openCount: totals.openCount,
			trusted,
		},
		items: summaries.map((s, i) => ({
			...s,
			ledger: toLedger(pcs[i] as PlayerContractDoc),
		})),
		stats: totals.stats,
	};
}

export async function playerContractOptions(
	userId: string | null,
	now = new Date()
): Promise<PlayerContractOptions> {
	const [modules, maps, gamemodes, servers] = await Promise.all([
		lawOptions(),
		knownMaps(),
		knownGamemodes(),
		knownServers(),
	]);
	let personal: Pick<
		PlayerContractOptions,
		"balanceCents" | "eligibility" | "todayFundedCents" | "trusted"
	> = {
		balanceCents: null,
		eligibility: null,
		todayFundedCents: 0,
		trusted: false,
	};
	if (userId) {
		const [standing, balances, today, trusted, open] = await Promise.all([
			standingOf(userId, now),
			getBalances(userId),
			fundedToday(userId, now),
			isTrustedAuthor(userId, now),
			PlayerContractModel.countDocuments({
				authorId: userId,
				status: { $in: [...OPEN_STATUSES] },
			}),
		]);
		const reasons = standing ? authorReasons(standing) : ["Profile not found."];
		if (open >= L.maxOpenPerAuthor) {
			reasons.push(`You already have ${L.maxOpenPerAuthor} open contracts.`);
		}
		personal = {
			balanceCents: balances?.credits ?? 0,
			eligibility: { ok: reasons.length === 0, reasons },
			todayFundedCents: today,
			trusted,
		};
	}
	return {
		...personal,
		classes: [...PLAYER_CONTRACT_CLASSES],
		gamemodes,
		maps,
		modules: modules
			.filter((m) => isTracked(m.code, gamemodes))
			.map((m) => ({
				class: m.class,
				code: m.code,
				description: m.description,
				gamemodes: gamemodes.filter((g) => gamemodeTracks(g, m.code)),
				label: m.label,
			})),
		servers: servers.map((s) => ({ id: s.id, name: s.name })),
		teams: [...PLAYER_CONTRACT_TEAMS],
	};
}
