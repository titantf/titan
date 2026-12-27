import { lazy, Suspense } from "react";

import { AccountCard } from "../components/home-account";
import { HomeCampaign } from "../components/home-campaign";
import { DownloadsCard } from "../components/home-downloads";
import { HomeHero } from "../components/home-hero";
import { HomeLive } from "../components/home-live";
import { ServersCard } from "../components/home-servers";
import { UpdatesCard } from "../components/home-updates";
import { WantCard } from "../components/home-want";
import { MacSetup } from "../components/mac-setup";
import { PageBody } from "../components/page";

// The website's card (#1973): its own chunk.
const HomeStorm = lazy(() =>
	import("../components/home-storm").then((m) => ({ default: m.HomeStorm }))
);

/**
 * The launcher at a glance, laid out as Designer 2's mock-up (#654): the
 * play header, the next Overcharge Storm (#1973), what is live on titan.tf
 * today (#892), a limited campaign (#1684), then live servers (wider) beside
 * who wants to play what (#2202), then downloads beside account, then the
 * updates. Cards in a row share its height.
 */
export function HomePage({ onGo }: { onGo: (page: string) => void }) {
	return (
		<PageBody className="space-y-4 pt-4">
			<HomeHero />
			<Suspense fallback={null}>
				<HomeStorm />
			</Suspense>
			<HomeLive />
			<HomeCampaign />
			<MacSetup />
			<div className="grid @3xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-4">
				<ServersCard />
				<WantCard />
			</div>
			<div className="grid @3xl:grid-cols-2 gap-4">
				<DownloadsCard onGo={onGo} />
				<AccountCard onGo={onGo} />
			</div>
			<UpdatesCard />
		</PageBody>
	);
}
