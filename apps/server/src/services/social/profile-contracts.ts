// The Contracts tab of a profile (#3638): the hub's own cards of a player, for
// somebody else to look at. The same answer for everyone who may see it. Left
// out: what is still secret (a campaign behind a code, a step not open yet and
// what it pays), what only their guild may read, and what is only theirs (what
// they paid, the drop fee, pins and reports). Reads only, starts nothing.

import type { HubContract } from "@hype/contracts/contracts-hub";
import type { ProfileContracts } from "@hype/contracts/profile-contracts";
import { UserChallengeModel } from "@hype/db";
import type { Types } from "mongoose";

import { loadActive } from "../game/quests-law/quest-rows";
import { heldChallenges } from "../progression/hub/hub-challenges";
import { groupContracts } from "../progression/hub/hub-groups";
import { heldQuests } from "../progression/hub/hub-quests";
import { heldContracts } from "../progression/hub/hub-runs";
import { hubShared } from "../progression/hub/hub-shared";
import { isModerator, type Viewer } from "./viewer";

interface ContractsOwner {
	plusUntil?: Date | null;
	settings?: { privateContracts?: boolean | null } | null;
	steamId: string;
	userId: Types.ObjectId;
}

/** May `viewer` see this player's contracts? Themselves and moderators always. */
export const canViewContracts = (
	{ settings, userId }: Pick<ContractsOwner, "settings" | "userId">,
	viewer: Viewer | null
): boolean =>
	!settings?.privateContracts ||
	viewer?.id === String(userId) ||
	isModerator(viewer);

const SHOWN = new Set<HubContract["status"]>([
	"active",
	"complete",
	"rewarded",
]);

/** Only a guild can pick it, and only its members may read it. */
const isGuildOnly = (card: HubContract) =>
	card.guildContractId !== undefined && card.wantId === undefined;

/** A campaign nobody hears of without its code. */
const needsCode = ({ pack }: HubContract) =>
	Boolean(pack?.event && !pack.eventId);

/** Every campaign runs for everyone: only one they got somewhere in is theirs. */
const isStarted = ({ status, tasks }: HubContract) =>
	status === "rewarded" || tasks.some(({ progress }) => progress > 0);

/**
 * The campaigns of a player. Every live campaign is read for its cards, so one
 * short look comes first: who got nowhere in any has none to show (#1459).
 */
async function campaigns(
	userId: Types.ObjectId,
	now: Date
): Promise<HubContract[]> {
	const started = await UserChallengeModel.exists({
		$or: [{ progress: { $gt: 0 } }, { status: "completed" }],
		userId,
	});
	return started ? await heldChallenges(userId, now) : [];
}

/** The card as everyone may see it. */
function publicCard(card: HubContract): HubContract {
	const {
		dropFees: _dropFees,
		entryFee: _entryFee,
		guildContractId: _guildContractId,
		wantId: _wantId,
		...shown
	} = card;
	return {
		...shown,
		dropFeeCents: null,
		...(card.pack && {
			pack: {
				...card.pack,
				steps: card.pack.steps.filter(({ taskId }) => taskId !== null),
			},
		}),
		pinned: false,
		reportedByMe: false,
		reports: 0,
	};
}

export async function profileContracts(
	owner: ContractsOwner,
	now = new Date()
): Promise<ProfileContracts> {
	const { plusUntil = null, settings, steamId, userId } = owner;
	const person = { steamId, userId };
	// What several parts need is read once, as in the hub.
	const shared = hubShared(userId, now);
	const [runs, quests, packs, groups] = await Promise.all([
		heldContracts(userId, now, ["rewarded"], shared),
		heldQuests(person, { plusUntil }, now, {
			active: loadActive(person),
			pass: shared.pass,
		}),
		campaigns(userId, now),
		groupContracts(person, now, undefined, shared.pass),
	]);
	const cards = [
		...runs.cards.filter((card) => !isGuildOnly(card)),
		...quests.cards,
		...packs.filter((card) => isStarted(card) && !needsCode(card)),
	];
	return {
		contracts: cards.filter(({ status }) => SHOWN.has(status)).map(publicCard),
		groups: groups.filter(({ mine, paid }) => paid || mine > 0),
		hidden: Boolean(settings?.privateContracts),
		now: now.toISOString(),
	};
}
