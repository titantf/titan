// The parties everybody sees (titantf/titan#2202): the ones with a free place
// that want players, and the one behind an invite link.
import {
	type OpenParty,
	PARTY_ASK_MS,
	type PartyPreview,
	readPartyCode,
} from "@hype/contracts/party";
import { mongoose, PartyModel } from "@hype/db";

import { blockedEitherWay } from "../../social/block-checks";
import { cached } from "../../stats/cache";
import type { Sign } from "../interested/wants-rules";
import {
	isAway,
	isListed,
	memberOf,
	type PartyRow,
	type Playing,
	pruned,
} from "./rules";
import { findPartyOf, loadPlaying } from "./store";
import { openViews } from "./view";

const LISTED_MAX = 50;
/** Parties read for who wants to play what: the ones used last. */
const WANTING_MAX = 500;
/** Every open Play page asks: the parties are read this often. */
const TTL_MS = 3000;

const listed = (now: Date) =>
	cached("servers:party:open", TTL_MS, async () => {
		const [found, playing] = await Promise.all([
			PartyModel.find({ joinMode: { $in: ["open", "ask"] } })
				.sort({ "members.seenAt": -1 })
				.limit(LISTED_MAX * 2)
				.lean<PartyRow[]>(),
			loadPlaying(now),
		]);
		return found
			.flatMap((party) => pruned(party, playing, now) ?? [])
			.filter((party) => isListed(party, playing, now));
	});

interface Signs {
	partyId: string;
	signs: Sign[];
}

/** What the party plays, said by each member who is there. */
function signsOf(found: PartyRow, playing: Playing, now: Date): Signs[] {
	const party = pruned(found, playing, now);
	const target = party?.target;
	if (!target) {
		return [];
	}
	const looking = isListed(party, playing, now);
	return [
		{
			partyId: String(party._id),
			signs: party.members
				.filter((member) => !isAway(member, playing, now))
				.map(({ joinedAt, steamId, userId }) => ({
					at: joinedAt,
					by: "party",
					looking,
					steamId,
					target,
					userId: String(userId),
				})),
		},
	];
}

const allSigns = (now: Date) =>
	cached("servers:party:signs", TTL_MS, async () => {
		const [found, playing] = await Promise.all([
			PartyModel.find({ target: { $type: "string" } })
				.sort({ expiresAt: -1 })
				.limit(WANTING_MAX)
				.lean<PartyRow[]>(),
			loadPlaying(now),
		]);
		return found.flatMap((party) => signsOf(party, playing, now));
	});

/**
 * Who wants to play what with their party, the members of every party with a
 * target. `viewer` sees their own as it is this moment.
 */
export async function partySigns(
	viewer: mongoose.Types.ObjectId | null,
	now: Date
): Promise<Sign[]> {
	const [all, own] = await Promise.all([
		allSigns(now),
		viewer ? findPartyOf(viewer) : null,
	]);
	const me = String(viewer);
	const others = all.filter(
		({ partyId, signs }) =>
			!(
				viewer &&
				(partyId === String(own?._id) ||
					signs.some(({ userId }) => userId === me))
			)
	);
	const mine = own ? signsOf(own, await loadPlaying(now), now) : [];
	return [...others, ...mine].flatMap(({ signs }) => signs);
}

/**
 * Read anew each time: the button answers the press at once. A question that
 * lapsed may still be stored, and the leader does not see it any more.
 */
async function askedIds(
	userId: mongoose.Types.ObjectId,
	now: Date
): Promise<Set<string>> {
	const sentAt = { $gt: new Date(now.getTime() - PARTY_ASK_MS) };
	const rows = await PartyModel.find({
		requests: { $elemMatch: { sentAt, userId } },
	})
		.select("_id")
		.limit(LISTED_MAX)
		.lean();
	return new Set(rows.map((row) => String(row._id)));
}

/** Parties with a place left, the fullest first. */
export async function openParties(
	viewerId: string | null,
	now = new Date()
): Promise<OpenParty[]> {
	const parties = await listed(now);
	const viewer = viewerId ? new mongoose.Types.ObjectId(viewerId) : null;
	const [blocked, asked] = await Promise.all([
		blockedEitherWay(
			viewer,
			parties.flatMap((party) => party.members.map((one) => one.userId))
		),
		viewer ? askedIds(viewer, now) : new Set<string>(),
	]);
	const shown = parties
		.filter(
			(party) =>
				!(
					(viewer && memberOf(party, viewer)) ||
					party.members.some((one) => blocked.has(String(one.userId)))
				)
		)
		.sort(
			(a, b) =>
				b.members.length - a.members.length ||
				b.createdAt.getTime() - a.createdAt.getTime()
		)
		.slice(0, LISTED_MAX);
	return (await openViews(shown, viewer, now)).map((view) => ({
		...view,
		asked: asked.has(view.id),
	}));
}

/** The party behind a link; null when the link is old. */
export async function previewParty(
	code: string,
	viewerId: string | null,
	now = new Date()
): Promise<PartyPreview> {
	const found = await PartyModel.findOne({
		code: readPartyCode(code) ?? "",
	}).lean<PartyRow | null>();
	const party = found && pruned(found, await loadPlaying(now), now);
	const viewer = viewerId ? new mongoose.Types.ObjectId(viewerId) : null;
	const [view = null] = party ? await openViews([party], viewer, now) : [];
	return { party: view };
}
