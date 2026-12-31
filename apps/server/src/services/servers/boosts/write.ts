// Placing, moving and removing a server boost (titantf/titan#429). One row per
// member and slot, changed in a transaction: of two requests at once for the
// same slot one wins, the other runs again and sees what the first one did.
import { boostFreeAt } from "@hype/contracts/server-boosts-rules";
import {
	GameServerModel,
	type mongoose,
	ProfileModel,
	ServerBoostModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import { log } from "evlog";

import { HttpError, notFound } from "../../../lib/http";
import { logStaffAction, type StaffActor } from "../../admin/logs";
import { isPlusActive } from "../../core/badges";
import { notify } from "../../core/notifications";
import { forgetServerBoosts } from "../../game/economy/boosts";
import { clearCache } from "../../stats/cache";
import { cleanHostname } from "../format";
import { LISTED_SERVERS } from "../servers-live";
import { forgetServerBoostRevs } from "./game";
import { settleServerBoostLevels } from "./levels";
import { BOOSTED_SERVERS_KEY } from "./read";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export interface BoostChange {
	/** The server it goes on; null takes it off. */
	serverId: ObjectId | null;
	slot: number;
	userId: ObjectId;
}

/**
 * After the commit: the game and the server list show the change on their next
 * read, and the boosters hear of a new level.
 */
async function boostsChanged(serverIds: readonly ObjectId[]): Promise<void> {
	if (serverIds.length === 0) {
		return;
	}
	for (const serverId of serverIds) {
		forgetServerBoosts(serverId);
	}
	forgetServerBoostRevs();
	clearCache("servers:views");
	clearCache(BOOSTED_SERVERS_KEY);
	try {
		await settleServerBoostLevels(serverIds);
	} catch (error) {
		// The boost is placed; the job tells the level within a minute.
		log.warn({
			action: "server_boost.level_later",
			error: error instanceof Error ? error.message : String(error),
		});
	}
}

const isListed = async (serverId: ObjectId, session: Session) =>
	(await GameServerModel.exists({ _id: serverId, ...LISTED_SERVERS }).session(
		session
	)) !== null;

/** Puts the boost on `serverId`. Returns the servers this changed. */
async function place(
	{ slot, userId }: BoostChange,
	serverId: ObjectId,
	now: Date,
	session: Session
): Promise<ObjectId[]> {
	const profile = await ProfileModel.findOne({ userId })
		.select({ plusUntil: 1 })
		.session(session)
		.lean();
	if (!isPlusActive(profile?.plusUntil, now)) {
		throw new HttpError(
			403,
			"PLUS_REQUIRED",
			"Server boosts are for Titan+ members."
		);
	}
	if (!(await isListed(serverId, session))) {
		throw notFound("Server not found");
	}
	const row = await ServerBoostModel.findOne({ slot, userId })
		.session(session)
		.lean();
	if (!row) {
		await ServerBoostModel.create([{ placedAt: now, serverId, slot, userId }], {
			session,
		});
		return [serverId];
	}
	const from = row.serverId ?? null;
	if (now < boostFreeAt(row.placedAt)) {
		if (from && String(from) === String(serverId)) {
			// Asked twice: it is there already, and its 48 hours do not restart.
			return [];
		}
		// A boost on a server that is gone or hidden does not have to wait.
		if (!from || (await isListed(from, session))) {
			throw new HttpError(
				409,
				"BOOST_WAIT",
				"A boost can be placed again 7 days after it was placed."
			);
		}
	}
	await ServerBoostModel.updateOne(
		{ _id: row._id },
		{ $set: { placedAt: now, serverId } },
		{ session }
	);
	return from ? [from, serverId] : [serverId];
}

/** Takes the boost off its server; `placedAt` stays, so the wait runs on. */
async function takeOff(
	{ slot, userId }: BoostChange,
	session: Session
): Promise<ObjectId[]> {
	const row = await ServerBoostModel.findOneAndUpdate(
		{ serverId: { $ne: null }, slot, userId },
		{ $set: { serverId: null } },
		{ session }
	).lean();
	return row?.serverId ? [row.serverId] : [];
}

/**
 * Sets where one of the member's boosts is. Sending the same change again
 * changes nothing. Placing needs active Titan+ (403 PLUS_REQUIRED), a listed
 * server (404) and a boost that is not waiting (409 BOOST_WAIT).
 */
export async function setServerBoost(
	change: BoostChange,
	now = new Date()
): Promise<void> {
	const run = () =>
		withTransaction((session) =>
			change.serverId
				? place(change, change.serverId, now, session)
				: takeOff(change, session)
		);
	const changed = await run().catch((error: unknown) => {
		// Two first placings of one slot: the unique index lets one in, and the
		// second run finds its row.
		if (isDuplicateKeyError(error)) {
			return run();
		}
		throw error;
	});
	await boostsChanged(changed);
}

/**
 * Staff take a boost off a server; the staff log line and the message to the
 * member are written with it.
 */
export async function removeServerBoost({
	actor,
	id,
	reason,
}: {
	actor: StaffActor;
	id: string;
	reason: string;
}): Promise<void> {
	const changed = await withTransaction(async (session) => {
		const row = await ServerBoostModel.findOneAndUpdate(
			{ _id: id, serverId: { $ne: null } },
			{ $set: { serverId: null } },
			{ session }
		).lean();
		if (!row?.serverId) {
			throw notFound("This boost is not on a server any more.");
		}
		const server = await GameServerModel.findById(row.serverId)
			.select({ address: 1, alias: 1 })
			.session(session)
			.lean();
		const owner = await ProfileModel.findOne({ userId: row.userId })
			.select({ name: 1, steamId: 1 })
			.session(session)
			.lean();
		const where = server
			? cleanHostname(server.alias ?? "") || server.address
			: String(row.serverId);
		await logStaffAction(
			actor,
			`removed the server boost of ${owner?.name || "Unknown"} <${owner?.steamId ?? String(row.userId)}> from ${where}: ${reason}`,
			{ on: { target: `server-boost:${id}` }, session }
		);
		// Staff who remove their own boost know it already.
		if (String(row.userId) !== String(actor.id)) {
			await notify(
				{
					category: "system",
					href: "/servers/boosts",
					message: `Staff took your boost off ${server ? where : "its server"}: "${reason}". The 7 days still count from when you placed it.`,
					recipientId: row.userId,
					title: "Server boost removed",
					type: "boost.removed",
				},
				session
			);
		}
		return [row.serverId];
	});
	await boostsChanged(changed);
}
