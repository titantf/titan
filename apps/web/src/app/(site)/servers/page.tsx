import type { Metadata } from "next";

import { ServersPage } from "@/components/servers/servers-page";
import { REGION_SLUGS } from "@/components/servers/utils";

export const metadata: Metadata = {
	description:
		"Play on Titan: one press to join, the server list, parties looking for players and a random server.",
	title: "Play",
};

export default async function Page({
	searchParams,
}: {
	searchParams: Promise<{ connect?: string; region?: string }>;
}) {
	const { connect, region } = await searchParams;
	return (
		<ServersPage
			connect={connect}
			region={region && REGION_SLUGS.has(region) ? region : ""}
		/>
	);
}
