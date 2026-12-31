// Players as the titles pages name them: face, name, flair and name tags.
//
// Privacy: a private profile is never named here (it maps to null), except
// to the player themselves in their own row (`viewerPlayer`).
import { plainPlayerName } from "@hype/contracts/colour-codes";
import type { TitlePlayer } from "@hype/contracts/titles";
import { type mongoose, ProfileModel } from "@hype/db";

import {
	FLAIR_PROFILE_FIELD,
	flairRefOf,
	UNUSUAL_PROFILE_FIELD,
} from "../flair/ref";
import {
	activeLoadoutPreset,
	loadNameTags,
	NAME_TAG_PROFILE_FIELD,
} from "../inventory/name-tags";

const HEX_COLOR = /^[0-9a-f]{3,8}$/i;

const PLAYER_FIELDS = `userId steamId name avatar nameColor plusUntil settings.privateProfile ${FLAIR_PROFILE_FIELD} ${UNUSUAL_PROFILE_FIELD}`;

interface HolderProfile {
	avatar?: string;
	flair?: unknown;
	name?: string;
	nameColor?: string;
	plusUntil?: Date | null;
	settings?: { privateProfile?: boolean | null } | null;
	steamId: string;
	userId: unknown;
	wardrobe?: unknown;
}

const toTitlePlayer = (p: HolderProfile): TitlePlayer => ({
	avatar: p.avatar ?? "",
	flair: flairRefOf(p),
	name: plainPlayerName(p.name) || p.steamId,
	nameColor: HEX_COLOR.test(p.nameColor ?? "") ? (p.nameColor ?? "") : "",
	steamId: p.steamId,
});

/** Holder profiles by user id; a private one maps to null. */
export async function holderPlayers(
	rows: readonly { userId: string | null }[]
): Promise<Map<string, TitlePlayer | null>> {
	const ids = [...new Set(rows.flatMap((r) => (r.userId ? [r.userId] : [])))];
	if (ids.length === 0) {
		return new Map();
	}
	const profiles = await ProfileModel.find({ userId: { $in: ids } })
		.select(PLAYER_FIELDS)
		.lean<HolderProfile[]>();
	return new Map(
		profiles.map((p) => [
			String(p.userId),
			p.settings?.privateProfile === true ? null : toTitlePlayer(p),
		])
	);
}

/**
 * Puts the name tags each player wears on the given player objects (by user
 * id), one batched read. Tags are decoration: when the read fails the names
 * stand without them.
 */
export async function addNameTags(
	byUser: ReadonlyMap<string, readonly TitlePlayer[]>
): Promise<void> {
	if (byUser.size === 0) {
		return;
	}
	try {
		const profiles = await ProfileModel.find({
			userId: { $in: [...byUser.keys()] },
		})
			.select(`userId ${NAME_TAG_PROFILE_FIELD}`)
			.lean<{ gameSettings?: unknown; userId: mongoose.Types.ObjectId }[]>();
		const tags = await loadNameTags(
			profiles.map((p) => ({
				preset: activeLoadoutPreset(p.gameSettings),
				userId: p.userId,
			}))
		);
		for (const [userId, players] of byUser) {
			const worn = tags.get(userId);
			for (const player of worn ? players : []) {
				player.tags = worn;
			}
		}
	} catch {
		// The page stands without tags.
	}
}

/** The signed-in player for their own row, whatever their privacy setting. */
export async function viewerPlayer(
	userId: string
): Promise<TitlePlayer | null> {
	const profile = await ProfileModel.findOne({ userId })
		.select(PLAYER_FIELDS)
		.lean<HolderProfile>();
	if (!profile) {
		return null;
	}
	const player = toTitlePlayer(profile);
	await addNameTags(new Map([[userId, [player]]]));
	return player;
}
