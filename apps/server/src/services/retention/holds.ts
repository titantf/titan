// Holds: players whose rows no retention rule deletes while the hold lasts.
// - Active bans: a `bans` row that is permanent or not yet expired and not
//   revoked, or the ban mirrored onto `user.banned` (the sign-in check).
// - Open tickets (reports and appeals are tickets): the author, every SteamID
//   written in the ticket or its replies, and the player a player report
//   names (`ref.id`, the nickname typed in the form).
// Each held player is held by user id, SteamID64 and lower-case name, so a
// row that carries only one of them is still found.
import {
	BanModel,
	SupportReplyModel,
	SupportTicketModel,
	TICKET_STATUS,
	UserModel,
} from "@hype/db";

import { steamIdsIn } from "./steam-mentions";

/** Case-insensitive, like the names players type into a report. */
const NAME_COLLATION = { locale: "en", strength: 2 } as const;

export interface Holds {
	/** Active `bans` rows plus users still banned through `user.banned`. */
	activeBans: number;
	/** Lower-case names of held players and nicknames named by open reports. */
	names: ReadonlySet<string>;
	openTickets: number;
	steamIds: ReadonlySet<string>;
	userIds: ReadonlySet<string>;
}

interface Seeds {
	names: Set<string>;
	nicknames: Set<string>;
	steamIds: Set<string>;
	userIds: Set<string>;
}

const addId = (set: Set<string>, value: unknown) => {
	if (value !== null && value !== undefined && String(value) !== "") {
		set.add(String(value));
	}
};

async function addActiveBans(seeds: Seeds, now: Date): Promise<number> {
	const [rows, mirrored] = await Promise.all([
		BanModel.find(
			{
				$or: [{ permanent: true }, { expiresAt: { $gt: now } }],
				revokedAt: { $exists: false },
			},
			{ steamId: 1, userId: 1 }
		).lean(),
		UserModel.find(
			{
				$or: [{ banExpires: null }, { banExpires: { $gt: now } }],
				banned: true,
			},
			{ _id: 1, steamId: 1 }
		).lean(),
	]);
	for (const row of rows) {
		addId(seeds.steamIds, row.steamId);
		addId(seeds.userIds, row.userId);
	}
	for (const user of mirrored) {
		addId(seeds.steamIds, user.steamId);
		addId(seeds.userIds, user._id);
	}
	return rows.length + mirrored.length;
}

async function addOpenTickets(seeds: Seeds): Promise<number> {
	const tickets = await SupportTicketModel.find(
		{ status: { $ne: TICKET_STATUS.closed } },
		{ message: 1, ref: 1, steamId: 1, subject: 1, userId: 1 }
	).lean();
	if (tickets.length === 0) {
		return 0;
	}
	const replies = await SupportReplyModel.find(
		{ ticketId: { $in: tickets.map((t) => t._id) } },
		{ message: 1 }
	).lean();
	const texts = replies.map((r) => r.message);
	for (const ticket of tickets) {
		addId(seeds.userIds, ticket.userId);
		addId(seeds.steamIds, ticket.steamId);
		const refId = ticket.ref?.id ?? "";
		texts.push(ticket.subject, ticket.message, refId);
		if (ticket.ref?.type === "player" && refId.trim() !== "") {
			seeds.nicknames.add(refId.trim().toLowerCase());
		}
	}
	for (const text of texts) {
		for (const id of steamIdsIn(text ?? "")) {
			seeds.steamIds.add(id);
		}
	}
	return tickets.length;
}

/** Complete every held player's ids and name from their user document. */
async function addUsers(seeds: Seeds): Promise<void> {
	const byId = [...seeds.userIds];
	const bySteamId = [...seeds.steamIds];
	const [known, named] = await Promise.all([
		byId.length + bySteamId.length === 0
			? []
			: UserModel.find(
					{
						$or: [{ _id: { $in: byId } }, { steamId: { $in: bySteamId } }],
					},
					{ _id: 1, name: 1, steamId: 1 }
				).lean(),
		seeds.nicknames.size === 0
			? []
			: UserModel.find(
					{ name: { $in: [...seeds.nicknames] } },
					{ _id: 1, name: 1, steamId: 1 }
				)
					.collation(NAME_COLLATION)
					.lean(),
	]);
	for (const user of [...known, ...named]) {
		addId(seeds.userIds, user._id);
		addId(seeds.steamIds, user.steamId);
		if (user.name) {
			seeds.names.add(user.name.toLowerCase());
		}
	}
	for (const nickname of seeds.nicknames) {
		seeds.names.add(nickname);
	}
}

/** Every hold that applies right now. Reads only. */
export async function loadHolds(now: Date): Promise<Holds> {
	const seeds: Seeds = {
		names: new Set(),
		nicknames: new Set(),
		steamIds: new Set(),
		userIds: new Set(),
	};
	const activeBans = await addActiveBans(seeds, now);
	const openTickets = await addOpenTickets(seeds);
	await addUsers(seeds);
	return {
		activeBans,
		names: seeds.names,
		openTickets,
		steamIds: seeds.steamIds,
		userIds: seeds.userIds,
	};
}
