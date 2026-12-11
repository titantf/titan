// Profile lookups + notifications used across the commerce services.
import { NotificationModel, ProfileModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";
import { CommerceError } from "./errors";

const OBJECT_ID = /^[a-f0-9]{24}$/iu;

import { escapeRegex } from "@hype/db/lib/text";
import type { ClientSession, ObjectId } from "./types";

export interface CommerceProfile {
	_id: ObjectId;
	avatar?: string | null;
	credits?: number;
	gems?: number;
	luckycoins?: number;
	name?: string | null;
	nameColor?: string | null;
	plusUntil?: Date | null;
	score?: number;
	steamId: string;
	tradeUrl?: string | null;
	userId: ObjectId;
}

const PROFILE_FIELDS =
	"userId steamId name avatar nameColor gems credits luckycoins score plusUntil tradeUrl";

export async function getProfileByUserId(
	userId: string | ObjectId,
	session?: ClientSession | null
): Promise<CommerceProfile> {
	const profile = await ProfileModel.findOne({ userId }, PROFILE_FIELDS, {
		session,
	}).lean<CommerceProfile>();
	if (!profile) {
		throw new CommerceError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	return profile;
}

/** Recipient by Better Auth user id (gift flows). */
export async function getRecipient(
	recipientId: string,
	session?: ClientSession | null
): Promise<CommerceProfile> {
	if (!OBJECT_ID.test(recipientId)) {
		throw new CommerceError(400, "INVALID_RECIPIENT", "Invalid recipient");
	}
	const profile = await ProfileModel.findOne(
		{ userId: recipientId },
		PROFILE_FIELDS,
		{ session }
	).lean<CommerceProfile>();
	if (!profile) {
		throw new CommerceError(400, "INVALID_RECIPIENT", "Invalid recipient");
	}
	return profile;
}

/** Any SteamID format (Steam2/Steam3/64/account id) → profile (admin tools). */
export async function getProfileBySteamInput(
	input: string
): Promise<CommerceProfile> {
	const steamId = tryToSteamId64(input.trim());
	if (!steamId) {
		throw new CommerceError(400, "INVALID_STEAMID", "Invalid Steam ID");
	}
	const profile = await ProfileModel.findOne(
		{ steamId },
		PROFILE_FIELDS
	).lean<CommerceProfile>();
	if (!profile) {
		throw new CommerceError(404, "PROFILE_NOT_FOUND", "Player not found");
	}
	return profile;
}

/** Recipient search (legacy search_recipients: 3+ characters). */
export async function searchRecipients(query: string, limit = 10) {
	const q = query.trim();
	if (q.length < 3) {
		return [];
	}
	const steamId = tryToSteamId64(q);
	const filter = steamId
		? { steamId }
		: { name: { $options: "i", $regex: escapeRegex(q) } };
	const rows = await ProfileModel.find(filter, "userId steamId name avatar")
		.sort({ lastSeenWebAt: -1 })
		.limit(limit)
		.lean<CommerceProfile[]>();
	return rows.map((p) => ({
		avatar: p.avatar ?? "",
		id: String(p.userId),
		name: p.name ?? "",
		steamId: p.steamId,
	}));
}

export interface NotifyInput {
	message: string;
	payload?: Record<string, unknown>;
	recipientId: string | ObjectId;
	senderId?: string | ObjectId;
	title: string;
	type: string;
}

export async function notify(
	input: NotifyInput,
	session?: ClientSession | null
): Promise<void> {
	await NotificationModel.create(
		[
			{
				category: "system",
				message: input.message,
				payload: input.payload,
				recipientId: input.recipientId,
				senderId: input.senderId,
				title: input.title,
				type: input.type,
			},
		],
		{ session }
	);
}
