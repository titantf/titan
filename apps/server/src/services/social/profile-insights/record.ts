// Profile insights, the counting side (#924): who came by a player's posts
// and profile today. One row per player, reader and UTC day, where the reader
// is a code that changes every day, so no row says who it was. Own visits and
// bots don't count. The numbers are read in ./overview.
import { isIngame } from "@hype/contracts/ingame";
import { bareLink } from "@hype/contracts/profile-insight-rules";
import {
	PROFILE_LINK_KEYS,
	type ProfileViewSource,
} from "@hype/contracts/profile-insights";
import {
	FollowModel,
	mongoose,
	ProfileModel,
	ProfileViewerModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { logEvent } from "../../../lib/request-log";
import { countryCode } from "../../stats/countries";
import { userBySteamId } from "../follows";
import { type Reader, readerCode, utcDay } from "../reader";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

/** The game's own browser says so itself, whatever the page sent. */
export function viewSourceOf(
	reader: Reader,
	from: ProfileViewSource
): ProfileViewSource {
	return isIngame({ userAgent: reader.agent }) ? "game" : from;
}

/** The reader's rows of today with these players, made when missing. */
async function touchRows(
	players: ObjectIdT[],
	follows: (player: ObjectIdT) => boolean,
	reader: Reader,
	now: Date
): Promise<void> {
	const day = utcDay(now);
	const viewer = readerCode(reader, day);
	if (!viewer || players.length === 0) {
		return;
	}
	// Cloudflare's "XX" (unknown) and "T1" (Tor) are no country.
	const country = countryCode(reader.country);
	try {
		await ProfileViewerModel.bulkWrite(
			players.map((userId) => ({
				updateOne: {
					filter: { day, userId, viewer },
					update: {
						$setOnInsert: {
							createdAt: now,
							follower: follows(userId),
							...(country ? { country } : {}),
						},
					},
					upsert: true,
				},
			})),
			{ ordered: false }
		);
	} catch (error) {
		// Two tabs at once: the other one made the row.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
}

/** The reader saw posts of these players. Best effort, like all counting. */
export async function noteViewers(
	authorIds: ObjectIdT[],
	followed: ReadonlySet<string>,
	reader: Reader,
	now: Date
): Promise<void> {
	const byId = new Map(authorIds.map((id) => [String(id), id] as const));
	try {
		await touchRows(
			[...byId.values()],
			(id) => followed.has(String(id)),
			reader,
			now
		);
	} catch (error) {
		logEvent("warn", { action: "social.insights.viewer_failed" }, error);
	}
}

/** The player behind a profile the reader opened; null when it's their own. */
async function visitedPlayer(steamId: string, reader: Reader) {
	const { userId } = await userBySteamId(steamId);
	return reader.viewer?.id === String(userId) ? null : userId;
}

async function touchVisit(userId: ObjectIdT, reader: Reader, now: Date) {
	const follower =
		reader.viewer !== null &&
		(await FollowModel.exists({
			followeeId: userId,
			followerId: new ObjectId(reader.viewer.id),
		})) !== null;
	await touchRows([userId], () => follower, reader, now);
}

/** POST /insights/profiles/:steamId/view: 1 when it counted. */
export async function recordProfileView(
	steamId: string,
	from: ProfileViewSource,
	reader: Reader,
	now = new Date()
): Promise<number> {
	const day = utcDay(now);
	const viewer = readerCode(reader, day);
	const userId = viewer ? await visitedPlayer(steamId, reader) : null;
	if (!(viewer && userId)) {
		return 0;
	}
	await touchVisit(userId, reader, now);
	const result = await ProfileViewerModel.updateOne(
		{ day, profileAt: { $exists: false }, userId, viewer },
		{ $set: { from: viewSourceOf(reader, from), profileAt: now } }
	);
	return result.modifiedCount;
}

const ADDRESS = /(?:https?:\/\/|www\.)[^\s)\]>"'<]+/giu;
const SENTENCE_END = /[.,;:!?*_]+$/u;

/** The link as it is stored; null when the profile has no such link. */
async function profileLink(
	userId: ObjectIdT,
	link: string
): Promise<string | null> {
	if ((PROFILE_LINK_KEYS as readonly string[]).includes(link)) {
		return link;
	}
	const bare = bareLink(link);
	const profile = await ProfileModel.findOne({ userId }, "bio").lean<{
		bio?: string | null;
	}>();
	const inBio = (profile?.bio ?? "").match(ADDRESS) ?? [];
	const known = inBio.map((address) =>
		bareLink(address.replace(SENTENCE_END, ""))
	);
	return bare && known.includes(bare) ? bare : null;
}

/** POST /insights/profiles/:steamId/link: 1 when it counted. */
export async function recordLinkClick(
	steamId: string,
	link: string,
	reader: Reader,
	now = new Date()
): Promise<number> {
	const day = utcDay(now);
	const viewer = readerCode(reader, day);
	const userId = viewer ? await visitedPlayer(steamId, reader) : null;
	const known = userId ? await profileLink(userId, link) : null;
	if (!(viewer && userId && known)) {
		return 0;
	}
	await touchVisit(userId, reader, now);
	const result = await ProfileViewerModel.updateOne(
		{ day, userId, viewer },
		{ $addToSet: { links: known } }
	);
	return result.modifiedCount;
}
