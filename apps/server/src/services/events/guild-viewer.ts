// Who may see a guild-only event (#6338): the members its guild has now, and
// site staff who open its address. For everyone else it does not exist, the
// host after leaving included. The reads of EventModel leave these events out
// by themselves; the few that pass WITH_GUILD_ONLY ask here.
import { type GuildRank, guildCan } from "@hype/contracts/guilds-limits";
import {
	EventModel,
	GuildMemberModel,
	mongoose,
	WITH_GUILD_ONLY,
} from "@hype/db";

import { type Actor, canView, type EventLean, isHost, isStaff } from "./access";
import type { ObjectIdT, Session } from "./types";

/** The guild a player is in, and their rank there. */
export interface GuildSeat {
	guildId: ObjectIdT;
	rank: GuildRank;
}

export const seatOf = async (
	viewer: Pick<Actor, "userId"> | null
): Promise<GuildSeat | null> =>
	viewer
		? await GuildMemberModel.findOne(
				{ userId: viewer.userId },
				{ guildId: 1, rank: 1 }
			).lean<GuildSeat>()
		: null;

const FOR_EVERYONE = { guildOnly: { $ne: true } };

/** The events of one guild for its members alone. */
export const ofGuild = ({ guildId }: Pick<GuildSeat, "guildId">) => ({
	guildId,
	guildOnly: true,
});

/** What a player finds in a list: public events and those of their guild. */
export const foundBy = (seat: GuildSeat | null): Record<string, unknown> =>
	seat ? { $or: [FOR_EVERYONE, ofGuild(seat)] } : FOR_EVERYONE;

/** What a player may do with a guild-only event. */
export interface GuildEventAccess {
	/** Change and cancel it: the officers and the Guildmaster. */
	manages: boolean;
	member: boolean;
	/** Open its page. */
	opens: boolean;
}

export function guildEventAccess(
	event: Pick<EventLean, "deleted" | "guildId" | "hostId">,
	viewer: Actor | null,
	seat: GuildSeat | null
): GuildEventAccess {
	const member =
		seat !== null && String(seat.guildId) === String(event.guildId);
	const manages = member && guildCan(seat.rank, "events");
	return {
		manages,
		member,
		opens:
			isStaff(viewer) ||
			(member && (!event.deleted || manages || isHost(viewer, event))),
	};
}

/** Any event by id, the guild-only ones too: check the reader next. */
export async function loadAnyEvent(
	id: string,
	session?: Session
): Promise<EventLean | null> {
	return mongoose.isValidObjectId(id)
		? await EventModel.findById(id, null, WITH_GUILD_ONLY)
				.session(session ?? null)
				.lean<EventLean>()
		: null;
}

/** An event whose page the viewer may open, else null. */
export async function loadViewable(
	id: string,
	viewer: Actor | null
): Promise<EventLean | null> {
	const event = await loadAnyEvent(id);
	if (!event) {
		return null;
	}
	const opens = event.guildOnly
		? guildEventAccess(event, viewer, await seatOf(viewer)).opens
		: canView(viewer, event);
	return opens ? event : null;
}

/** The members who may read the comments under a guild-only event. */
export async function guildEventReaders(
	event: Pick<EventLean, "deleted" | "guildId" | "hostId">
): Promise<ObjectIdT[]> {
	const members = event.guildId
		? await GuildMemberModel.find(
				{ guildId: event.guildId },
				{ rank: 1, userId: 1 }
			).lean<{ rank: GuildRank; userId: ObjectIdT }[]>()
		: [];
	return members
		.filter(
			({ rank, userId }) =>
				!event.deleted ||
				guildCan(rank, "events") ||
				String(userId) === String(event.hostId)
		)
		.map(({ userId }) => userId);
}
