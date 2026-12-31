import type { Metadata, Route } from "next";
import { notFound, redirect } from "next/navigation";

import { apiGetOrNull } from "@/lib/api";
import { type PageSearchParams, wholeQueryOf } from "@/lib/search-query";

/** Only seen when nobody has the link: every other visit is sent on. */
export const metadata: Metadata = { title: "Player not found" };

/**
 * Legacy profile URLs: profiles/{id} (legacy numeric id), profiles/{steamid},
 * p/{customurl}, profiles/me (legacy profile.php) → /u/{steamId64}. The query
 * goes along: `?tab=inventory` is a tab of the profile (lib/addresses/profile.ts).
 */
export default async function ProfileRedirect({
	params,
	searchParams,
}: {
	params: Promise<{ key: string }>;
	searchParams: Promise<PageSearchParams>;
}) {
	const key = decodeURIComponent((await params).key);
	const query = wholeQueryOf(await searchParams);
	if (key === "me") {
		const me = await apiGetOrNull<{ steamId: string }>(
			"/api/social/profiles/me"
		);
		redirect((me ? `/u/${me.steamId}${query}` : "/profiles") as Route);
	}
	const ref = await apiGetOrNull<{ steamId: string }>(
		"/api/social/profiles/resolve",
		{ key }
	);
	if (!ref) {
		notFound();
	}
	redirect(`/u/${ref.steamId}${query}` as Route);
}
