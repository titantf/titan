"use client";

// The profile's place for "Sponsored servers" (#1169). The server rows (the
// server list's own, with pings and favourites) are a chunk of their own
// (next/dynamic), out of the profile's first load (webperf,
// scripts/webperf/bundle-budget.ts). For a player who sponsors none (`initial`
// null) it renders nothing and asks for nothing; otherwise it keeps the
// players on their servers live.

import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import type { ServerView } from "@/components/servers/types";
import { api } from "@/lib/api-client";
import { optionalPart } from "@/lib/optional-part";
import { livePoll } from "@/lib/query-policy";

/** GET /api/servers/sponsored-by/:steamId */
export interface SponsoredServers {
	servers: ServerView[];
}

const ProfileSponsoredServers = dynamic(
	() =>
		optionalPart(
			import("./profile-sponsored-servers").then(
				(m) => m.ProfileSponsoredServers
			)
		),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

export function ProfileSponsoredSlot({
	initial,
	steamId,
}: {
	initial: SponsoredServers | null;
	steamId: string;
}) {
	const { data } = useQuery({
		enabled: initial !== null,
		initialData: initial ?? undefined,
		queryFn: () =>
			api.get<SponsoredServers>(`/api/servers/sponsored-by/${steamId}`),
		queryKey: ["servers", "sponsored-by", steamId],
		refetchInterval: livePoll(30_000),
		retry: false,
	});
	return data && data.servers.length > 0 ? (
		<ProfileSponsoredServers servers={data.servers} />
	) : null;
}
