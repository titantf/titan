import type { AdventState } from "@hype/contracts/advent";
import type { Metadata } from "next";

import { UPDATE_NAME } from "@/components/legends/legends-data";
import { LegendsPage } from "@/components/legends/legends-page";
import { apiGet } from "@/lib/api";
import { getFestiveOpen } from "@/lib/festive-contracts";
import { getLegendsHunt } from "@/lib/legends-hunt";

export const metadata: Metadata = {
	description:
		"The 2026 titan.tf major update: the old banners raised, a new Loadout, servers with your own ping, all 125 taunts and snow for the winter.",
	title: `${UPDATE_NAME} Update`,
};

export default async function ReturnOfTheLegendsPage() {
	const [festiveOpen, hunt, advent] = await Promise.all([
		getFestiveOpen(),
		getLegendsHunt(),
		// The calendar is a seasonal extra: a failed read leaves it out.
		apiGet<AdventState>("/api/advent").catch(() => null),
	]);
	return <LegendsPage advent={advent} festiveOpen={festiveOpen} hunt={hunt} />;
}
