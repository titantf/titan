import { defenceDay } from "@hype/contracts/farm-defence-rules";
import type { FarmRaids } from "@hype/contracts/farm-raid";
import type { Metadata } from "next";

import { DefenceBoardSection } from "@/components/arcade/farm/defence/defence-board";
import { DefenceGame } from "@/components/arcade/farm/defence/defence-game";
import { DefenceSignedOut } from "@/components/arcade/farm/defence/defence-signed-out";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

const PATH = "/arcade/farm/defence";

export const metadata: Metadata = pageMetadata({
	description:
		"Farm defence: plant crops that shoot, soak and sap to hold off TF2 robots in five lanes. A new challenge every day, the same for everyone.",
	path: PATH,
	title: "Farm defence",
});

export default async function FarmDefencePage() {
	const me = await getMe();
	const today = defenceDay(new Date());
	const raids = me ? await apiGetForPage<FarmRaids>("/api/farm/raids") : null;
	return (
		<PageContainer className="space-y-5">
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: "Titan Farm", path: "/arcade/farm" },
					{ name: "Farm defence", path: PATH },
				])}
			/>
			<PageHeader
				description="Robots are after your barn. Hold five lanes with crops that fight."
				title="Farm defence"
			/>
			{raids ? (
				<DefenceGame initialRaids={raids} today={today} />
			) : (
				<DefenceSignedOut callbackURL={PATH} today={today} />
			)}
			<DefenceBoardSection />
		</PageContainer>
	);
}
