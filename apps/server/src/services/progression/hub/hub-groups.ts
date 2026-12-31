// The group contracts of the hub (titantf/titan#196): what a server, a team or
// a party fills together, how far the one the player helps is today, and their
// own part of it. A visitor, or a player who added nothing yet, sees what they
// ask and pay.
import type { HubGroup } from "@hype/contracts/contracts-hub";
import {
	GameGroupQuestPartModel,
	GameGroupQuestPayoutModel,
	GameGroupQuestRunModel,
	GameServerModel,
} from "@hype/db";
import { groupDay, groupDayEnd } from "@hype/game-contract";

import type { BattlepassStatus } from "../../game/quests-law/battlepass";
import {
	type GroupDef,
	type GroupParty,
	groupPartyOf,
	openGroupQuests,
	partyRun,
	readRunKey,
} from "../../game/quests-law/group-defs";
import { type QuestOwner, questReward } from "../../game/quests-law/quest-rows";
import { staffPlace } from "../../servers/format";
import { liveHostnames } from "../../servers/live-names";
import { moduleDescriptions, questRewards, ruleOf } from "./hub-parts";
import { type HubShared, hubShared } from "./hub-shared";

const NO_PASS: BattlepassStatus = { campaign: null, level: 0, xp: 0 };
/** Own parts read: a player rarely adds to more than a few servers a day. */
const MAX_PARTS = 200;

interface ServerRow {
	_id: unknown;
	address: string;
	alias?: string | null;
	region?: string | null;
}

interface OwnPart {
	points: number;
	runKey: string;
}

interface Mine {
	paid: ReadonlySet<string>;
	parts: OwnPart[];
	party: GroupParty | null;
	pass: BattlepassStatus;
}

async function mineOf(
	owner: QuestOwner | null,
	now: Date,
	readPass: HubShared["pass"]
): Promise<Mine> {
	if (!owner) {
		return { paid: new Set(), parts: [], party: null, pass: NO_PASS };
	}
	const { steamId, userId } = owner;
	const [parts, party, payouts, pass] = await Promise.all([
		GameGroupQuestPartModel.find(
			{ endsAt: { $gt: now }, steamId },
			{ points: 1, runKey: 1 }
		)
			.limit(MAX_PARTS)
			.lean(),
		groupPartyOf(userId, now),
		GameGroupQuestPayoutModel.find(
			{ day: groupDay(now), steamId },
			{ questId: 1 }
		).lean(),
		readPass(),
	]);
	return {
		paid: new Set(payouts.map((payout) => String(payout.questId))),
		parts,
		party,
		pass,
	};
}

/** The run to show: their party's, else the one they added the most to. */
function partOf(
	{ id, scope }: GroupDef,
	{ parts, party }: Mine
): OwnPart | null {
	if (scope === "party") {
		const key = party && partyRun(id, party).key;
		return key
			? (parts.find((part) => part.runKey === key) ?? {
					points: 0,
					runKey: key,
				})
			: null;
	}
	const own = parts.filter(
		(part) => readRunKey(part.runKey).questId === String(id)
	);
	return own.length > 0
		? own.reduce((a, b) => (b.points > a.points ? b : a))
		: null;
}

async function serverNames(
	keys: readonly string[]
): Promise<Map<string, string>> {
	const places = keys.map(readRunKey).filter(({ scope }) => scope !== "party");
	if (places.length === 0) {
		return new Map();
	}
	const [servers, hostnames] = await Promise.all([
		GameServerModel.find(
			{ _id: { $in: [...new Set(places.map((place) => place.placeId))] } },
			{ address: 1, alias: 1, region: 1 }
		).lean<ServerRow[]>(),
		liveHostnames(),
	]);
	return new Map(
		servers.map((server) => {
			const id = String(server._id);
			return [id, staffPlace(server, hostnames.get(id)).name];
		})
	);
}

const partyEnd = (party: GroupParty | null): string | null =>
	party ? party.endsAt.toISOString() : null;

/**
 * `owner` null: a visitor, or a player no game server knows yet. `open`: the
 * open ones, the same for everybody, when that read is on its way.
 */
export async function groupContracts(
	owner: QuestOwner | null,
	now: Date,
	open = openGroupQuests(now),
	readPass = hubShared(owner?.userId ?? null, now).pass
): Promise<HubGroup[]> {
	// What the player has does not wait for which contracts are open (#3182).
	const [defs, mine, descriptions] = await Promise.all([
		open,
		mineOf(owner, now, readPass),
		open.then((found) => moduleDescriptions(found.map((def) => def.code))),
	]);
	if (defs.length === 0) {
		return [];
	}
	const rows = defs.map((def) => ({ def, part: partOf(def, mine) }));
	const keys = rows.flatMap(({ part }) => part?.runKey ?? []);
	const [runs, names] = await Promise.all([
		keys.length > 0
			? GameGroupQuestRunModel.find(
					{ key: { $in: keys } },
					{ goal: 1, key: 1, minPart: 1, progress: 1 }
				).lean()
			: [],
		serverNames(keys),
	]);
	const runOf = new Map(runs.map((run) => [run.key, run]));
	const dayEnd = groupDayEnd(groupDay(now)).toISOString();
	return rows.map(({ def, part }) => {
		const run = part ? runOf.get(part.runKey) : undefined;
		const place = part && readRunKey(part.runKey);
		const goal = run?.goal ?? def.goal;
		return {
			description: def.description,
			endsAt: def.scope === "party" ? partyEnd(mine.party) : dayEnd,
			goal,
			hard: def.hard,
			id: String(def.id),
			mine: part?.points ?? 0,
			minPart: run?.minPart ?? def.minPart,
			paid: mine.paid.has(String(def.id)),
			place: (place && names.get(place.placeId)) || null,
			progress: Math.min(goal, Math.max(0, Math.trunc(run?.progress ?? 0))),
			rewards: questRewards(
				questReward(
					{ pay: def.pay, plusOnly: false, reward: def.reward },
					mine.pass
				)
			),
			rule: ruleOf(def.code, def.filter, descriptions),
			scope: def.scope,
			team: place?.team ?? null,
		};
	});
}
