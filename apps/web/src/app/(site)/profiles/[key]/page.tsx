import type { Metadata, Route } from "next";
import { notFound, redirect } from "next/navigation";

import { apiGetOrNull } from "@/lib/api";

/** Only seen when nobody has the link: every other visit is sent on. */
export const metadata: Metadata = { title: "Player not found" };

/**
 * Legacy profile URLs: profiles/{id} (legacy numeric id), profiles/{steamid},
 * p/{customurl}, profiles/me (legacy profile.php) → /u/{steamId64}.
 */
export default async function ProfileRedirect({
	params,
}: {
	params: Promise<{ key: string }>;
}) {
	const key = decodeURIComponent((await params).key);
	if (key === "me") {
		const me = await apiGetOrNull<{ steamId: string }>(
			"/api/social/profiles/me"
		);
		redirect((me ? `/u/${me.steamId}` : "/profiles") as Route);
	}
	const ref = await apiGetOrNull<{ steamId: string }>(
		"/api/social/profiles/resolve",
		{ key }
	);
	if (!ref) {
		notFound();
	}
	redirect(`/u/${ref.steamId}` as Route);
}
