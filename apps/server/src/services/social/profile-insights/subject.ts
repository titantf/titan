// Whose insights a request is about (#924): the player's own, or for staff
// (mod and up) any player's.
import { mongoose } from "@hype/db";

import { loadAuthors, unknownAuthor } from "../authors";
import { socialForbidden } from "../errors";
import { userBySteamId } from "../follows";
import { isModerator, type Viewer } from "../viewer";

export interface InsightSubject {
	id: mongoose.Types.ObjectId;
	name: string;
	steamId: string;
}

async function cardOf(id: mongoose.Types.ObjectId): Promise<InsightSubject> {
	const card = (await loadAuthors([id])).get(String(id));
	const { name, steamId } = card ?? unknownAuthor(String(id));
	return { id, name, steamId };
}

export async function insightSubject(
	viewer: Viewer | null,
	player?: string
): Promise<InsightSubject> {
	if (!viewer) {
		throw socialForbidden("Sign in to see your insights");
	}
	const own = new mongoose.Types.ObjectId(viewer.id);
	const me = await cardOf(own);
	if (!player || player === me.steamId) {
		return me;
	}
	if (!isModerator(viewer)) {
		throw socialForbidden("Only the player can see their insights");
	}
	return cardOf((await userBySteamId(player)).userId);
}
