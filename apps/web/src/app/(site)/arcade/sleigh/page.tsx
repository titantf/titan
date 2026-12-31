import { sleighSeason } from "@hype/contracts/sleigh-season";
import type { Metadata } from "next";
import { connection } from "next/server";

import { Until } from "@/components/arcade/hub/status-parts";
import { SleighBoardSection } from "@/components/arcade/sleigh/sleigh-board";
import { SleighClosed } from "@/components/arcade/sleigh/sleigh-closed";
import { SleighGame } from "@/components/arcade/sleigh/sleigh-game";
import { SleighRewards } from "@/components/arcade/sleigh/sleigh-rewards";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { pageMetadata } from "@/lib/seo";

const PATH = "/arcade/sleigh";
const NAME = "Smissmas Sleigh Run";

export const metadata: Metadata = pageMetadata({
	description:
		"Smissmas Sleigh Run: fly over snowy TF2 rooftops, drop presents down the chimneys and dodge sentry rockets. A new route every day in December.",
	path: PATH,
	title: NAME,
});

/** Open in December, closed the rest of the year: the server's clock decides
 * at every visit (#2046). */
export default async function SleighPage() {
	await connection();
	const season = sleighSeason(new Date());
	return (
		<PageContainer className="space-y-5">
			<JsonLd
				data={breadcrumbList([
					{ name: "Arcade", path: "/arcade" },
					{ name: NAME, path: PATH },
				])}
			/>
			<PageHeader
				description={
					season.open ? (
						<>
							Every chimney wants something.{" "}
							<Until
								before="Open for"
								ended="Closed until 1 December"
								to={season.closesAt.toISOString()}
							/>
							.
						</>
					) : (
						"The arcade game that comes back every December."
					)
				}
				title={NAME}
			/>
			{season.open ? (
				<>
					<SleighGame />
					<SleighRewards year={season.year} />
				</>
			) : (
				<SleighClosed season={season} />
			)}
			<SleighBoardSection />
		</PageContainer>
	);
}
