// Staff tools for factions: rename (name and/or tag) and disband. The routes
// gate them with requireRole (rename: mod, disband: admin) and pass the
// staff member as `actor`; every action writes its own staff log entry with
// the before and after values and the reason, inside the transaction.
import {
	FactionMemberModel,
	FactionModel,
	mongoose,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import { clearCache } from "../stats/cache";
import type { FactionLean } from "./dto";
import { factionNotFound } from "./errors";
import { mapDuplicate, nameTaken, tagTaken } from "./guards";
import { deleteFaction } from "./ranks";
import { FACTION_LIST_CACHE } from "./stats";

async function loadById(
	id: string,
	session: mongoose.ClientSession
): Promise<FactionLean> {
	const faction = mongoose.isObjectIdOrHexString(id)
		? await FactionModel.findById(id, null, { session }).lean<FactionLean>()
		: null;
	if (!faction) {
		throw factionNotFound();
	}
	return faction;
}

const label = (f: { name: string; tag: string }) => `[${f.tag}] ${f.name}`;

/** Staff (mod): give a faction a new name and/or tag. */
export async function staffRenameFaction(
	actor: StaffActor,
	id: string,
	input: { name?: string; reason: string; tag?: string }
): Promise<FactionLean> {
	try {
		return await withTransaction(async (session) => {
			const faction = await loadById(id, session);
			const set: Record<string, string> = {};
			if (input.tag !== undefined && input.tag !== faction.tag) {
				if (
					await FactionModel.exists({
						_id: { $ne: faction._id },
						tag: input.tag,
					}).session(session)
				) {
					throw tagTaken();
				}
				set.tag = input.tag;
			}
			if (input.name !== undefined && input.name !== faction.name) {
				const nameKey = input.name.toLowerCase();
				if (
					await FactionModel.exists({
						_id: { $ne: faction._id },
						nameKey,
					}).session(session)
				) {
					throw nameTaken();
				}
				set.name = input.name;
				set.nameKey = nameKey;
			}
			if (Object.keys(set).length === 0) {
				return faction;
			}
			await FactionModel.updateOne(
				{ _id: faction._id },
				{ $set: set },
				{ session }
			);
			const after = { ...faction, ...set } as FactionLean;
			await logStaffAction(
				actor,
				`renamed faction ${label(faction)} (${String(faction._id)}) to ${label(after)} (${input.reason})`,
				{ session }
			);
			await NotificationModel.create(
				[
					{
						category: "team",
						message: `Staff renamed your faction ${label(faction)} to ${label(after)}. Reason: ${input.reason}`,
						payload: { href: `/factions/${after.tag}`, tag: after.tag },
						recipientId: faction.ownerId,
						title: "Your faction was renamed",
						type: "faction.renamed",
					},
				],
				{ session }
			);
			return after;
		});
	} catch (error) {
		throw mapDuplicate(error);
	} finally {
		clearCache(FACTION_LIST_CACHE);
	}
}

/** Staff (admin): disband a faction. */
export async function staffDisbandFaction(
	actor: StaffActor,
	id: string,
	reason: string
): Promise<void> {
	await withTransaction(async (session) => {
		const faction = await loadById(id, session);
		const members = await FactionMemberModel.countDocuments(
			{ factionId: faction._id },
			{ session }
		);
		await deleteFaction(faction, {
			message: `Staff disbanded ${label(faction)}. Reason: ${reason}`,
			session,
		});
		await logStaffAction(
			actor,
			`disbanded faction ${label(faction)} (${String(faction._id)}, ${members} members) (${reason})`,
			{ session }
		);
	});
	clearCache(FACTION_LIST_CACHE);
}
