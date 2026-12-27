// The API view of a bounty head (#52), the one place that turns the stored
// head into what the site draws: the inventory, the item page, the trophy
// shelf and the Bounties board all read it here. The victim's own switch is
// asked at every read: hiding "Worn in game", or a private profile, leaves
// the bare class head, also on heads taken before.
import type { BountyHead, HeadLook } from "@hype/contracts/bounty-head";
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { WORN_CLASSES, type WornClass } from "@hype/contracts/worn-look";
import {
	GamePlayerLookModel,
	InventoryItemModel,
	type mongoose,
	ProfileModel,
} from "@hype/db";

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
	/** Empty once the victim deleted their account. */
	victimSteamId: string;
}

export interface HeadVictims {
	/** The victim keeps what they wear to themselves. */
	hidden: (steamId: string) => boolean;
	/** Their name now, without colour codes, or undefined without a profile. */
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
		name: (steamId) => plainPlayerName(names.get(steamId)) || undefined,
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

interface StoredClassLook {
	at: Date;
	items?: StoredHeadItem[] | null;
	team: "blu" | "red";
}

/**
 * The heads of living players, in the class and cosmetics each last wore on a
 * server; one read for all of them. A player no server has seen has none.
 */
export async function lastWornHeads(
	steamIds: readonly string[],
	hidden: HeadVictims["hidden"]
): Promise<Map<string, HeadLook>> {
	const heads = new Map<string, HeadLook>();
	if (steamIds.length === 0) {
		return heads;
	}
	const docs = await GamePlayerLookModel.find(
		{ steamId: { $in: [...new Set(steamIds)] } },
		{ looks: 1, steamId: 1 }
	).lean<
		{ looks?: Record<string, StoredClassLook> | null; steamId: string }[]
	>();
	for (const { looks, steamId } of docs) {
		const [newest] = Object.entries(looks ?? {}).sort(
			([, a], [, b]) => b.at.getTime() - a.at.getTime()
		);
		const head =
			newest && headLook({ ...newest[1], class: newest[0] }, hidden(steamId));
		if (head) {
			heads.set(steamId, head);
		}
	}
	return heads;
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
					(plainPlayerName(head.victimName) ||
						head.victimSteamId ||
						"Unknown player"),
				steamId: head.victimSteamId,
			},
		}
	);
}

/** The stored head on each of these inventory copies, by copy id. */
export async function headsOnCopies(
	ids: readonly string[]
): Promise<Map<string, StoredBountyHead>> {
	if (ids.length === 0) {
		return new Map();
	}
	const rows = await InventoryItemModel.find(
		{ _id: { $in: ids } },
		{ bountyHead: 1 }
	).lean<
		{ _id: mongoose.Types.ObjectId; bountyHead?: StoredBountyHead | null }[]
	>();
	return new Map(
		rows.flatMap((row) =>
			row.bountyHead ? [[String(row._id), row.bountyHead] as const] : []
		)
	);
}

/** The view of each head, in order; null where the copy is no head. */
export async function bountyHeadViews(
	heads: readonly (StoredBountyHead | null | undefined)[]
): Promise<(BountyHead | null)[]> {
	const victims = await headVictims(
		heads.flatMap((head) => head?.victimSteamId || [])
	);
	return heads.map((head) => (head ? viewOf(head, victims) : null));
}
