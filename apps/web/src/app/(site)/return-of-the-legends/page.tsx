import type { Metadata } from "next";

import { UPDATE_NAME } from "@/components/legends/legends-data";
import { LegendsPage } from "@/components/legends/legends-page";
import { getFestiveOpen } from "@/lib/festive-contracts";

export const metadata: Metadata = {
	description:
		"The 2026 titan.tf major update: the old banners raised, a new Loadout, servers with your own ping, all 125 taunts and snow for the winter.",
	title: `${UPDATE_NAME} Update`,
};

export default async function ReturnOfTheLegendsPage() {
	return <LegendsPage festiveOpen={await getFestiveOpen()} />;
}
