import type { GuildSummary, MyGuilds } from "@hype/contracts/guilds";
import type { PageResult } from "@hype/contracts/pagination";
import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";

import { JoinView } from "@/components/guilds-hq/join/join-view";
import { openGuilds } from "@/components/guilds-hq/join/open-guilds";
import { boardFromList } from "@/components/guilds-hq/live/board-from-list";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = pageMetadata({
	description:
		"Titan guilds that take new members now, and what a guild gives you.",
	path: "/guilds/discover",
	title: "Join a guild",
});

/** The most guilds one list read returns. */
const LIST_LIMIT = 50;
/** Flags in the header. */
const LEADERS = 5;

/** /guilds/discover: for a player without a guild. With one, their own page. */
export default async function DiscoverGuildsPage() {
	const me = await getMe();
	const [list, mine] = await Promise.all([
		apiGetForPage<PageResult<GuildSummary>>("/api/guilds", {
			limit: LIST_LIMIT,
			page: 1,
		}),
		me ? apiGetOrNull<MyGuilds>("/api/guilds/me") : null,
	]);
	const own = mine?.membership?.guild;
	if (own) {
		redirect(`/guilds/${encodeURIComponent(own.tag)}` as Route);
	}
	const { rows } = boardFromList(list.items, null);
	const invites = mine?.invites ?? [];
	const invited = boardFromList(
		invites.map(({ guild }) => guild),
		null
	).rows;
	return (
		<JoinView
			leaders={rows.slice(0, LEADERS).map((row) => row.guild)}
			links={{
				board: "/guilds",
				hq: null,
				join: "/guilds/discover",
				manage: "/guilds",
			}}
			pending={[...invites, ...(mine?.requests ?? [])]}
			signedIn={Boolean(me)}
			suggestions={openGuilds(rows, invited)}
		/>
	);
}
