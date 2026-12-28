// What /api/v1 answers (#539). Only what titan.tf shows a signed-out visitor.
// The shapes are a promise to other people's programs (contracts/public-api):
// built by hand here, so a change on our own pages never changes them.
import type {
	PublicPlayer,
	PublicServer,
	PublicServerList,
} from "@hype/contracts/public-api";

import { ENV } from "../../env.server";
import { shownName } from "../core/user-cards";
import { getServerViews, type ServerView } from "../servers/live";
import { toAuthorSummary } from "../social/authors";
import { canViewProfile, enlisted, loadProfileDoc } from "../social/profiles";
import { cached } from "../stats/cache";
import { countryCode } from "../stats/countries";

const SERVERS_TTL_MS = 5000;

const TRAILING_SLASH = /\/+$/;

function toServer(view: ServerView, statusKnown: boolean): PublicServer {
	const { state } = view;
	const down = statusKnown ? "offline" : "unknown";
	return {
		address: view.address,
		bots: state?.bots ?? 0,
		id: view.serverId,
		locked: state?.locked ?? false,
		map: state?.map ?? "",
		name: state?.hostname || view.alias,
		players: state?.players ?? 0,
		region: view.region,
		slots: state?.slots ?? 0,
		status: state ? "online" : down,
	};
}

/** Every listed server; one computation per 5 seconds for all apps. */
export const publicServers = (): Promise<PublicServerList> =>
	cached("servers:public-api", SERVERS_TTL_MS, async () => {
		const { statusKnown, views } = await getServerViews(Date.now(), false);
		return {
			servers: views.map((view) => toServer(view, statusKnown)),
			updatedAt: new Date().toISOString(),
		};
	});

export async function publicPlayer(steamId: string): Promise<PublicPlayer> {
	const profile = await loadProfileDoc(steamId);
	const author = toAuthorSummary(profile, null);
	const open = canViewProfile(profile, null);
	return {
		avatar: author.avatar,
		country: open ? countryCode(profile.country) : null,
		joinedAt: open ? enlisted(profile.joinedAt, profile.legacyId).at : null,
		level: author.level,
		name: shownName(author.name),
		private: !open,
		steamId: profile.steamId,
		url: `${ENV.BETTER_AUTH_URL.replace(TRAILING_SLASH, "")}/u/${profile.steamId}`,
	};
}
