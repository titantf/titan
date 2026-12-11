import type { FarmState } from "@hype/contracts/farm";
import type { Metadata } from "next";

import { FarmGame } from "@/components/arcade/farm/farm-game";
import { FarmSignedOut } from "@/components/arcade/farm/farm-signed-out";
import { apiGetForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Plant a seed, water it with the drips that fill your tank, and harvest it for credits and XP.",
	title: "Titan Farm",
};

const PATH = "/arcade/farm";

export default async function TitanFarmPage() {
	const me = await getMe();
	if (!me) {
		return <FarmSignedOut callbackURL={PATH} />;
	}
	const farm = await apiGetForPage<FarmState>("/api/farm", undefined, {
		callbackURL: PATH,
	});
	return <FarmGame initial={farm} />;
}
