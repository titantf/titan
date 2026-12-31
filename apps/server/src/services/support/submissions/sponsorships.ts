// Content-creator sponsorships (sponsorship.php).
import { SponsorshipRequestModel } from "@hype/db";
import { type CursorQuery, cursorFilter } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";

import { parseCreatorHandle } from "../../game/players-chat/creator";
import { alertStaff, DISCORD_COLORS } from "../discord";
import { SupportError, supportConflict } from "../errors";
import {
	type ClientSession,
	LOCK_TX,
	lockSends,
	type ObjectIdType,
} from "../mongo";
import { type Actor, openTicket } from "../tickets";
import { withTicketStatus } from "./shared";

/* ----------------------------- sponsorships ------------------------------- */

const YOUTUBE_ID = /^[\w-]{11}$/;
const YOUTUBE_HOST_PREFIX = /^(www\.|m\.|music\.)/;
const YOUTUBE_PATH_ID = /^\/(?:shorts|live|embed)\/([\w-]{11})/;

/** Canonical YouTube watch URL, or null if `link` is not a YouTube video link. */
export function normalizeYoutubeLink(link: string): string | null {
	let url: URL;
	try {
		url = new URL(link.trim());
	} catch {
		return null;
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") {
		return null;
	}
	const host = url.hostname.replace(YOUTUBE_HOST_PREFIX, "");
	let id: string | null = null;
	if (host === "youtu.be") {
		id = url.pathname.slice(1).split("/")[0] ?? null;
	} else if (host === "youtube.com") {
		if (url.pathname === "/watch") {
			id = url.searchParams.get("v");
		} else {
			const m = url.pathname.match(YOUTUBE_PATH_ID);
			id = m?.[1] ?? null;
		}
	}
	return id && YOUTUBE_ID.test(id)
		? `https://www.youtube.com/watch?v=${id}`
		: null;
}

/**
 * One payout per video: no other sponsorship may hold the link. Call it first
 * in the transaction that saves the link, so the same video sent twice at once
 * is refused the second time.
 */
export async function assertLinkFree(
	link: string,
	session: ClientSession,
	except?: ObjectIdType
) {
	await lockSends(`sponsorship:${link}`, session);
	const taken = await SponsorshipRequestModel.exists(
		except ? { _id: { $ne: except }, link } : { link }
	).session(session);
	if (taken) {
		throw supportConflict(
			"ALREADY_REQUESTED",
			"A sponsorship has already been requested for this video."
		);
	}
}

export async function submitYoutubeSponsorship(
	actor: Actor,
	input: { link: string; description: string; youtubeHandle: string }
) {
	const youtubeHandle = parseCreatorHandle(input.youtubeHandle);
	const link = normalizeYoutubeLink(input.link);
	if (!link) {
		throw new SupportError(
			400,
			"INVALID_LINK",
			"Enter a link to a YouTube video."
		);
	}
	const type = `YouTube Sponsorship (${link})`;
	const ticket = await withTransaction(async (session) => {
		// "Must not be submitted for a sponsorship request before".
		await assertLinkFree(link, session);
		const t = await openTicket({
			actor,
			category: "Sponsorship Request",
			message: `**Link**\n\n${link}\n \n**YouTube channel**\n\n@${youtubeHandle}\n \n**Description**\n\n${input.description}`,
			ref: { id: link, type: "sponsorship" },
			session,
			subject: type,
		});
		await SponsorshipRequestModel.create(
			[
				{
					description: input.description,
					link,
					platform: "youtube",
					steamId: actor.steamId ?? undefined,
					ticketId: t._id,
					type,
					userId: actor.userId,
					youtubeHandle,
				},
			],
			{ session }
		);
		return t;
	}, LOCK_TX);
	alertStaff({
		color: DISCORD_COLORS.created,
		description: input.description,
		ticketNumber: ticket.number,
		title: `New Sponsorship Request #${ticket.number}`,
	});
	return { number: ticket.number };
}

export async function listMySponsorships(userId: string, query: CursorQuery) {
	const docs = await SponsorshipRequestModel.find({
		userId,
		...cursorFilter(query.cursor),
	})
		.sort({ _id: -1 })
		.limit(query.limit + 1)
		.lean();
	return withTicketStatus(docs, query.limit);
}
