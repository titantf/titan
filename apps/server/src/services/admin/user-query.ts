// Pieces of the staff player lookup shared by the players list, the player
// page and the subscribers list.
import { parsePlayerQuery } from "@hype/contracts/tf2-steam";
import { DeviceSessionModel, mongoose, SessionModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";

import { codedPrefix } from "../core/player-words";
import { caseInsensitivePrefix } from "../core/text-search";
import { defaultSteamReader } from "../tf2/steam/default-reader";

/** `steamcommunity.com/profiles/<SteamID64>` (a pasted Steam profile link). */
const STEAM_PROFILE_URL_RE =
	/^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/profiles\/(\d{17})\/?(?:[?#].*)?$/i;

/**
 * A pasted `steamcommunity.com/id/<name>` link becomes the SteamID64 Steam
 * has for that custom profile name (one ResolveVanityURL call, only when the
 * server has its Steam Web API key). Anything else, or a failed lookup, is
 * returned as typed.
 */
export async function resolveProfileLink(
	raw: string | undefined,
	resolveVanity: (name: string) => Promise<string | null> = (name) => {
		const steam = defaultSteamReader();
		return steam.configured()
			? steam.resolveVanity(name)
			: Promise.resolve(null);
	}
): Promise<string | undefined> {
	const q = raw?.trim();
	const ref = q ? parsePlayerQuery(q) : null;
	if (ref?.kind !== "vanity") {
		return raw;
	}
	try {
		return (await resolveVanity(ref.vanity)) ?? raw;
	} catch {
		return raw;
	}
}

/**
 * Profile filter for a free-text query: name or username (case-insensitive
 * prefix, colour codes before the name ignored), a SteamID in any format or a
 * /profiles/ link (exact), or a user id. Empty query → `{}`.
 */
export function profileQuery(raw?: string): Record<string, unknown> {
	const q = raw?.trim();
	if (!q) {
		return {};
	}
	const steamId = tryToSteamId64(STEAM_PROFILE_URL_RE.exec(q)?.[1] ?? q);
	// Case-insensitive *prefix* ranges (indexed), never an unanchored regex
	// over every profile (CONVENTIONS → Performance guards).
	return {
		$or: [
			caseInsensitivePrefix("name", q),
			codedPrefix(q),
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
