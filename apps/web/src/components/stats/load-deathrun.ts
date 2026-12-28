// Server-side reads of the Deathrun records (#4164): server components only.
import type { DeathrunRecordList } from "@hype/contracts/deathrun";

import { apiGet } from "@/lib/api";
import { optionalRead } from "@/lib/optional-read";
import { getMe } from "@/lib/session";

import { type DeathrunView, deathrunQuery } from "./deathrun-records";

/** The viewer and their own best times with the same choices. */
export async function ownDeathrun(
	view: Partial<DeathrunView>
): Promise<{ me: string | null; own: DeathrunRecordList["items"] }> {
	const me = (await getMe())?.profile?.steamId ?? null;
	if (!me) {
		return { me, own: [] };
	}
	const query = new URLSearchParams(
		deathrunQuery({ ...view, page: 1, q: "" })
	).toString();
	const list = await optionalRead(
		apiGet<DeathrunRecordList>(
			`/api/social/profiles/${me}/deathrun${query ? `?${query}` : ""}`
		)
	);
	return { me, own: list?.items ?? [] };
}
