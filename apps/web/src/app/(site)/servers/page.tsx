import type { Metadata } from "next";

import { ServersPage } from "@/components/servers/servers-page";
import { REGION_SLUGS } from "@/components/servers/utils";

export const metadata: Metadata = {
	description:
		"The titan.tf lobby: who is playing where right now, and one press to join.",
	title: "Servers",
};

export default async function Page({
	searchParams,
}: {
	searchParams: Promise<{
		connect?: string;
		place?: string;
		region?: string;
		view?: string;
	}>;
}) {
	const { connect, place, region, view } = await searchParams;
	return (
		<ServersPage
			connect={connect}
			place={place}
			region={region && REGION_SLUGS.has(region) ? region : ""}
			view={view}
		/>
	);
}
