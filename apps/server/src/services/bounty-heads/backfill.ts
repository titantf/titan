// The heads claimed before a head was an item (#52): each claiming kill since
// 21 Dec 2026 stored the victim's head on the bounties it collected, and its
// hunter gets that head now, once. The claim's event id is unique on the
// copies, so a second run, or a run next to live claims, gives nothing twice.
import {
	GameBountyModel,
	GameInstallModel,
	GameServerModel,
	InventoryItemModel,
	type mongoose,
	ProfileModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { giveBountyHead } from "./give";
import { ensureBountyHeadItem } from "./item";
import { headVictims, type StoredHeadLook } from "./view";

type ObjectId = mongoose.Types.ObjectId;

interface ClaimedHead {
	_id: string;
	amountCents: number;
	claimedAt: Date;
	head: StoredHeadLook;
	hunterSteamId: string;
	victimSteamId: string;
}

export interface HeadBackfillResult {
	/** Kills that took a head. */
	claims: number;
	/** Of them, given by this run (dry run: that it would give). */
	given: number;
	/** The hunter has the item already. */
	held: number;
	/** Hunters among the given heads. */
	hunters: number;
	/** The hunter has no account here, so there is nobody to give it to. */
	noAccount: number;
}

/** Every kill that took a head, oldest first. */
const claimedHeads = (): Promise<ClaimedHead[]> =>
	GameBountyModel.aggregate<ClaimedHead>([
		{
			$match: {
				claimedBySteamId: { $type: "string", $ne: "" },
				claimEventId: { $type: "string" },
				head: { $exists: true },
				status: "claimed",
			},
		},
		{
			$group: {
				_id: "$claimEventId",
				amountCents: { $sum: "$amountCents" },
				claimedAt: { $min: "$claimedAt" },
				head: { $first: "$head" },
				hunterSteamId: { $first: "$claimedBySteamId" },
				victimSteamId: { $first: "$targetSteamId" },
			},
		},
		{ $sort: { claimedAt: 1, _id: 1 } },
	]).exec();

/** The server of each claim: its event id is `<install id>:<number>`. */
async function serversOf(
	eventIds: readonly string[]
): Promise<(eventId: string) => { id: ObjectId; name: string } | undefined> {
	const installOf = (eventId: string) =>
		eventId.slice(0, Math.max(0, eventId.lastIndexOf(":")));
	const installs = await GameInstallModel.find(
		{ installId: { $in: [...new Set(eventIds.map(installOf))] } },
		{ installId: 1, serverId: 1 }
	).lean<{ installId: string; serverId: ObjectId }[]>();
	const servers = await GameServerModel.find(
		{ _id: { $in: installs.map((row) => row.serverId) } },
		{ name: 1 }
	).lean<{ _id: ObjectId; name?: string }[]>();
	const nameOf = new Map(servers.map((row) => [String(row._id), row.name]));
	const byInstall = new Map(
		installs.map((row) => [row.installId, row.serverId])
	);
	return (eventId) => {
		const id = byInstall.get(installOf(eventId));
		const name = id && nameOf.get(String(id));
		return id && name ? { id, name } : undefined;
	};
}

export async function backfillBountyHeads({
	write,
}: {
	write: boolean;
}): Promise<HeadBackfillResult> {
	const claims = await claimedHeads();
	const eventIds = claims.map((claim) => claim._id);
	const [heldIds, profiles, serverOf, victims] = await Promise.all([
		InventoryItemModel.distinct("bountyHead.claimEventId", {
			"bountyHead.claimEventId": { $in: eventIds, $type: "string" },
		}),
		ProfileModel.find(
			{ steamId: { $in: [...new Set(claims.map((c) => c.hunterSteamId))] } },
			{ steamId: 1, userId: 1 }
		).lean<{ steamId: string; userId: ObjectId }[]>(),
		serversOf(eventIds),
		headVictims(claims.map((claim) => claim.victimSteamId)),
	]);
	const held = new Set(heldIds.map(String));
	const userOf = new Map(profiles.map((p) => [p.steamId, p.userId]));
	const result: HeadBackfillResult = {
		claims: claims.length,
		given: 0,
		held: 0,
		hunters: 0,
		noAccount: 0,
	};
	const hunters = new Set<string>();
	if (write) {
		await ensureBountyHeadItem();
	}
	for (const claim of claims) {
		const userId = userOf.get(claim.hunterSteamId);
		if (held.has(claim._id)) {
			result.held += 1;
			continue;
		}
		if (!userId) {
			result.noAccount += 1;
			continue;
		}
		const server = serverOf(claim._id);
		if (write) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one small transaction per head keeps the load on the database small
				await withTransaction((session) =>
					giveBountyHead(
						{ steamId: claim.hunterSteamId, userId },
						{
							amountCents: claim.amountCents,
							claimedAt: claim.claimedAt,
							claimEventId: claim._id,
							class: claim.head.class,
							items: victims.hidden(claim.victimSteamId)
								? []
								: (claim.head.items ?? []),
							serverId: server?.id,
							serverName: server?.name,
							team: claim.head.team,
							victimName: victims.name(claim.victimSteamId) ?? "",
							victimSteamId: claim.victimSteamId,
						},
						session
					)
				);
			} catch (error) {
				if (!isDuplicateKeyError(error)) {
					throw error;
				}
				result.held += 1;
				continue;
			}
		}
		result.given += 1;
		hunters.add(claim.hunterSteamId);
	}
	result.hunters = hunters.size;
	return result;
}
