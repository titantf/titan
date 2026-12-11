// Players as the item history and the drops feed show them. One rule for
// both: a player whose profile or inventory is private is "A private player"
// with no name, avatar or link, wherever they appear (also as a past owner),
// so walking serials or the feed cannot rebuild a private backpack (rest.md
// M-1). Banned accounts keep their name, as elsewhere on the site.
import { hasRole } from "@hype/auth";
import type { HistoryPlayer } from "@hype/contracts/item-history";
import { PRIVATE_PLAYER_NAME } from "@hype/contracts/item-history";
import type { mongoose } from "@hype/db";
import { ProfileModel } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

/** Who is looking. `null` is the public (and every cached, viewer-independent read). */
export interface HistoryViewer {
	id: string;
	role?: string | null;
}

export const isHistoryStaff = (viewer: HistoryViewer | null): boolean =>
	Boolean(viewer && hasRole(viewer.role, "mod"));

const PRIVATE_PLAYER: HistoryPlayer = {
	avatar: "",
	name: PRIVATE_PLAYER_NAME,
	nameColor: "",
	private: true,
	steamId: null,
};

/** The two privacy settings that hide a player from the history and the feed. */
export interface PrivacySettings {
	privateInventory?: boolean;
	privateProfile?: boolean;
}

/** The projection that reads both settings (pass to `ProfileModel.find`). */
export const PRIVACY_FIELDS = {
	"settings.privateInventory": 1,
	"settings.privateProfile": 1,
} as const;

/** True when the profile or the inventory is private. */
export const hidesItems = (
	settings: PrivacySettings | null | undefined
): boolean => Boolean(settings?.privateProfile || settings?.privateInventory);

interface ProfileRow {
	avatar?: string;
	name?: string;
	nameColor?: string;
	settings?: PrivacySettings | null;
	steamId: string;
	userId: ObjectId;
}

export interface HistoryPlayers {
	/** The player to show for a user id; null when there is no such id. */
	get: (userId: Id | null | undefined) => HistoryPlayer | null;
	/** True when the user's profile or inventory is private (whoever is looking). */
	isPrivate: (userId: Id | null | undefined) => boolean;
}

/**
 * Load the players of a page in one query. Staff (mod and up) and the player
 * themself see the real name of a private profile or inventory; everybody
 * else, and every cached read (`viewer: null`), gets the masked card.
 */
export async function loadHistoryPlayers(
	userIds: Iterable<Id | null | undefined>,
	viewer: HistoryViewer | null
): Promise<HistoryPlayers> {
	const ids = [
		...new Set([...userIds].filter((id): id is Id => Boolean(id)).map(String)),
	];
	const rows = ids.length
		? await ProfileModel.find(
				{ userId: { $in: ids } },
				{
					avatar: 1,
					name: 1,
					nameColor: 1,
					...PRIVACY_FIELDS,
					steamId: 1,
					userId: 1,
				}
			).lean<ProfileRow[]>()
		: [];
	const byId = new Map(rows.map((row) => [String(row.userId), row]));
	const staff = isHistoryStaff(viewer);
	const isPrivate = (userId: Id | null | undefined) =>
		Boolean(userId && hidesItems(byId.get(String(userId))?.settings));
	return {
		get(userId) {
			if (!userId) {
				return null;
			}
			const key = String(userId);
			const row = byId.get(key);
			if (!row) {
				return {
					avatar: "",
					name: "Unknown",
					nameColor: "",
					private: false,
					steamId: null,
				};
			}
			const hidden = hidesItems(row.settings);
			if (hidden && !(staff || viewer?.id === key)) {
				return PRIVATE_PLAYER;
			}
			return {
				avatar: row.avatar ?? "",
				name: row.name || "Unknown",
				nameColor: row.nameColor ?? "",
				// Staff and the owner see the name; the flag still says it is hidden from others.
				private: hidden,
				steamId: row.steamId,
			};
		},
		isPrivate,
	};
}
