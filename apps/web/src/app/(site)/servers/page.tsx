import type { Metadata } from "next";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { ServersPage } from "@/components/servers/servers-page";
import { REGION_SLUGS } from "@/components/servers/utils";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Pick a playlist and press PLAY: Titan joins the best Team Fortress 2 server for your ping. Live player counts, maps, friends playing, parties and every server.",
	path: "/servers",
	title: "Play",
});

export default async function Page({
	searchParams,
}: {
	searchParams: Promise<{
		connect?: string;
		region?: string;
	}>;
}) {
	const { connect, region } = await searchParams;
	return (
		<>
			<JsonLd data={breadcrumbList([{ name: "Play", path: "/servers" }])} />
			<ServersPage
				connect={connect}
				region={region && REGION_SLUGS.has(region) ? region : ""}
			/>
		</>
	);
}
