// The contracts hub read (`GET /api/progression/hub`): every contract run
// and quest of the player plus the job board, with the server clock, the
// side contract count, the group contracts (./hub-groups.ts), the drop timer
// of quests and the next restock. A
// visitor gets the board and the locked Titan+ quests only. Actions:
// ./hub-actions.ts.

import type { ContractsHub } from "@hype/contracts/contracts-hub";
import { mongoose, ProfileModel } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { QUESTS } from "@hype/game-contract";

import { timedPart } from "../../../lib/request-log";
import { calculateLevel } from "../../core/level";
import { placesOf } from "../../game/challenges-contracts/config";
import { openGroupQuests } from "../../game/quests-law/group-defs";
import { loadActive } from "../../game/quests-law/quest-rows";
import { heldChallenges } from "./hub-challenges";
import { groupContracts } from "./hub-groups";
import { nextRestockAt } from "./hub-parts";
import { lockedPlusQuests } from "./hub-plus-quests";
import { heldQuests } from "./hub-quests";
import { boardContracts, boardReads, heldContracts } from "./hub-runs";
import { type HubShared, hubShared } from "./hub-shared";

interface ViewerProfile {
	credits?: number | null;
	name?: string | null;
	plusUntil?: Date | null;
	score?: number | null;
	steamId?: string | null;
}

/** The profile, and the parts that need its level, SteamID or Titan+. */
async function profileParts(
	id: mongoose.Types.ObjectId | null,
	now: Date,
	shared: HubShared
) {
	// The board starts with the id and needs the level only at its end; which
	// group contracts are open needs nothing of the player (#3182).
	const early = id ? boardReads(id, now, shared) : undefined;
	const open = openGroupQuests(now);
	// Nobody waits for them when the profile cannot be read.
	early?.first.catch(() => undefined);
	open.catch(() => undefined);
	const profile = id
		? await ProfileModel.findOne(
				{ userId: id },
				{ credits: 1, name: 1, plusUntil: 1, score: 1, steamId: 1 }
			).lean<ViewerProfile>()
		: null;
	const viewer =
		id && profile
			? {
					level: calculateLevel(Math.max(0, profile.score ?? 0)),
					steamId: profile.steamId,
					userId: id,
				}
			: null;
	const owner =
		id && profile?.steamId ? { steamId: profile.steamId, userId: id } : null;
	const active = owner ? loadActive(owner) : undefined;
	const [board, quests, plusQuests, groups] = await Promise.all([
		timedPart(
			"board",
			viewer
				? boardContracts(viewer, now, shared, early)
				: boardContracts(null, now)
		),
		owner && active
			? timedPart(
					"quests",
					heldQuests(owner, { plusUntil: profile?.plusUntil }, now, {
						active,
						pass: shared.pass,
					})
				)
			: Promise.resolve(null),
		timedPart(
			"plusQuests",
			lockedPlusQuests(owner, profile?.plusUntil, now, {
				active,
				pass: shared.pass,
			})
		),
		timedPart("groups", groupContracts(owner, now, open, shared.pass)),
	]);
	return { board, groups, plusQuests, profile, quests };
}

export async function buildHub(
	userId: string | null,
	now = new Date()
): Promise<ContractsHub> {
	const id = userId ? new mongoose.Types.ObjectId(userId) : null;
	const shared = hubShared(id, now);
	// These two need only the id: they do not wait for the profile (#1459).
	const [{ board, groups, plusQuests, profile, quests }, held, packs] =
		await Promise.all([
			profileParts(id, now, shared),
			id ? timedPart("runs", heldContracts(id, now, undefined, shared)) : null,
			id ? timedPart("packs", heldChallenges(id, now)) : [],
		]);
	return {
		contracts: [
			...(held?.cards ?? []),
			...(quests?.cards ?? []),
			...plusQuests,
			...packs,
			// One they hold is not on offer to them (#1858).
			...board.cards.filter((c) => !held?.contractIds.has(c.id)),
		],
		groups,
		jobs: { nextRestockAt: nextRestockAt(now).toISOString() },
		now: now.toISOString(),
		places: placesOf(board.config, profile?.plusUntil, now),
		quests: quests?.quests ?? { max: QUESTS.maxActive, nextDropAt: null },
		side: board.side,
		syncedAt: isoOrNull(held?.lastProgressAt ?? null),
		viewer:
			id && userId
				? {
						credits: Math.max(0, Math.floor(profile?.credits ?? 0)),
						name: profile?.name ?? "",
						userId,
					}
				: null,
	};
}
