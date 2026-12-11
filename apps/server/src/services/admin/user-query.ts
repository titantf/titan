// Pieces of the staff player lookup shared by the players list, the player
// page and the subscribers list.
import { DeviceSessionModel, mongoose, SessionModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";

import { caseInsensitivePrefix } from "../core/text-search";

/**
 * Profile filter for a free-text query: name or username (case-insensitive
 * prefix), a SteamID in any format (exact), or a user id. Empty query → `{}`.
 */
export function profileQuery(raw?: string): Record<string, unknown> {
	const q = raw?.trim();
	if (!q) {
		return {};
	}
	const steamId = tryToSteamId64(q);
	// Case-insensitive *prefix* ranges (indexed), never an unanchored regex
	// over every profile (CONVENTIONS → Performance guards).
	return {
		$or: [
			caseInsensitivePrefix("name", q),
			caseInsensitivePrefix("username", q),
			...(steamId ? [{ steamId }] : []),
			...(mongoose.Types.ObjectId.isValid(q) && q.length === 24
				? [{ userId: new mongoose.Types.ObjectId(q) }]
				: []),
		],
	};
}

export interface SessionRow {
	country: string;
	createdAt: Date;
	id: string;
	impersonatedBy?: string | null;
	ipAddress?: string | null;
	userAgent?: string | null;
}

/** A player's live sessions, newest first; `full` adds IP and device. */
export async function loadSessions(
	userId: string | mongoose.Types.ObjectId,
	full: boolean
): Promise<SessionRow[]> {
	const sessions = await SessionModel.find(
		{ expiresAt: { $gt: new Date() }, userId },
		{ createdAt: 1, impersonatedBy: 1, ipAddress: 1, userAgent: 1 }
	)
		.sort({ createdAt: -1 })
		.limit(20)
		.lean();
	const devices = await DeviceSessionModel.find(
		{ sessionId: { $in: sessions.map((s) => s._id) } },
		{ country: 1, sessionId: 1 }
	).lean();
	const country = new Map(devices.map((d) => [String(d.sessionId), d.country]));
	return sessions.map((s) => ({
		country: country.get(String(s._id)) ?? "",
		createdAt: s.createdAt,
		id: String(s._id),
		...(full
			? {
					impersonatedBy: s.impersonatedBy ?? null,
					ipAddress: s.ipAddress ?? null,
					userAgent: s.userAgent ?? null,
				}
			: {}),
	}));
}
