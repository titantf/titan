// The API view of a bounty head (#52), the one place that turns the stored
// head into what the site draws: the inventory, the item page, the trophy
// shelf and the Bounties board all read it here. The victim's own switch is
// asked at every read: hiding "Worn in game", or a private profile, leaves
// the bare class head, also on heads taken before.
import type { BountyHead, HeadLook } from "@hype/contracts/bounty-head";
import { WORN_CLASSES, type WornClass } from "@hype/contracts/worn-look";
import { GamePlayerLookModel, type mongoose, ProfileModel } from "@hype/db";

import { itemView, type StoredItem } from "../worn-look/item-view";

export type StoredHeadItem = StoredItem;

/** The drawn part of a head as stored (on a claimed bounty and on a copy). */
export interface StoredHeadLook {
	class: string;
	items?: StoredHeadItem[] | null;
	team: "blu" | "red";
}

/** `InventoryItem.bountyHead` as it is written. */
export interface NewBountyHead {
	amountCents: number;
	claimEventId: string;
	claimedAt: Date;
	class: string;
	items: StoredHeadItem[];
	serverId?: mongoose.Types.ObjectId;
	serverName?: string;
	team: "blu" | "red";
	victimName: string;
	victimSteamId: string;
}

/** `InventoryItem.bountyHead` as read back. */
export interface StoredBountyHead extends StoredHeadLook {
	amountCents: number;
	claimedAt: Date | string;
	serverId?: mongoose.Types.ObjectId | null;
	serverName?: string | null;
	victimName?: string | null;
	victimSteamId: string;
}

export interface HeadVictims {
	/** The victim keeps what they wear to themselves. */
	hidden: (steamId: string) => boolean;
	/** Their name now, or undefined without a profile. */
	name: (steamId: string) => string | undefined;
}

/** Name and look privacy of the players the heads are of, in two reads. */
export async function headVictims(
	steamIds: Iterable<string>,
	session?: mongoose.ClientSession
): Promise<HeadVictims> {
	const ids = [...new Set(steamIds)];
	if (ids.length === 0) {
		return { hidden: () => false, name: () => undefined };
	}
	const options = session ? { session } : {};
	const profiles = await ProfileModel.find(
		{ steamId: { $in: ids } },
		{ name: 1, "settings.privateProfile": 1, steamId: 1 },
		options
	).lean<
		{
			name?: string;
			settings?: { privateProfile?: boolean } | null;
			steamId: string;
		}[]
	>();
	const switches = await GamePlayerLookModel.find(
		{ hidden: true, steamId: { $in: ids } },
		{ steamId: 1 },
		options
	).lean<{ steamId: string }[]>();
	const names = new Map(profiles.map((p) => [p.steamId, p.name]));
	const hidden = new Set([
		...switches.map((row) => row.steamId),
		...profiles.flatMap((p) => (p.settings?.privateProfile ? [p.steamId] : [])),
	]);
	return {
		hidden: (steamId) => hidden.has(steamId),
		name: (steamId) => names.get(steamId) || undefined,
	};
}

const isClass = (name: string): name is WornClass =>
	(WORN_CLASSES as readonly string[]).includes(name);

/** What the 3D head is drawn from; null for a class the site does not know. */
export function headLook(
	head: StoredHeadLook,
	hidden: boolean
): HeadLook | null {
	if (!isClass(head.class)) {
		return null;
	}
	return {
		class: head.class,
		items: hidden
			? []
			: (head.items ?? []).map((item) => itemView(item, head.team)),
		team: head.team,
	};
}

function viewOf(
	head: StoredBountyHead,
	victims: HeadVictims
): BountyHead | null {
	const look = headLook(head, victims.hidden(head.victimSteamId));
	return (
		look && {
			...look,
			amountCents: Math.round(head.amountCents),
			claimedAt: new Date(head.claimedAt).toISOString(),
			server:
				head.serverId && head.serverName
					? { id: String(head.serverId), name: head.serverName }
					: null,
			victim: {
				name:
					victims.name(head.victimSteamId) ??
					(head.victimName || head.victimSteamId),
				steamId: head.victimSteamId,
			},
		}
	);
}

/** The view of each head, in order; null where the copy is no head. */
export async function bountyHeadViews(
	heads: readonly (StoredBountyHead | null | undefined)[]
): Promise<(BountyHead | null)[]> {
	const victims = await headVictims(
		heads.flatMap((head) => (head ? [head.victimSteamId] : []))
	);
	return heads.map((head) => (head ? viewOf(head, victims) : null));
}
