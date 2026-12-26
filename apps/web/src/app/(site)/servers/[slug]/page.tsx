import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { MaWeaponBansSection } from "@/components/servers/ma-weapon-bans";
import {
	ServerDetail,
	type ServerDetailResponse,
} from "@/components/servers/server-detail";
import { ServerLobbyLater } from "@/components/servers/server-lobby-later";
import { ServersPage } from "@/components/servers/servers-page";
import {
	REGION_SLUGS,
	regionPlace,
	serverHref,
	serverName,
} from "@/components/servers/utils";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";
import { runsMachineAttacks } from "@/lib/ma-weapon-bans";
import { pageMetadata } from "@/lib/seo";
import { gameServerNode } from "@/lib/seo-schema";

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** Request-cached so generateMetadata and the page share one read. */
const loadServer = cache((id: string) =>
	OBJECT_ID.test(id)
		? apiGetOrNull<ServerDetailResponse>(`/api/servers/${id}`)
		: Promise.resolve(null)
);

export async function generateMetadata({
	params,
}: {
	params: Promise<{ slug: string }>;
}): Promise<Metadata> {
	const { slug } = await params;
	if (!REGION_SLUGS.has(slug)) {
		const detail = await loadServer(slug);
		if (!detail) {
			notFound();
		}
		const name = serverName(detail.server);
		return pageMetadata({
			description: `${name}, a Team Fortress 2 server on titan.tf: who is playing, the map now and the server's stats.`,
			// opengraph-image.tsx next to this page draws the server's card.
			image: null,
			path: `/servers/${slug}`,
			title: name,
		});
	}
	const place = regionPlace(slug);
	return pageMetadata({
		description: place
			? `The Titan Team Fortress 2 servers in ${place}: live player counts, maps and your ping to each one. Pick a playlist and press PLAY to join the best.`
			: "The Titan Team Fortress 2 servers by game version, with live player counts and maps.",
		path: `/servers/${slug}`,
		title: place ? `Servers in ${place}` : "Servers by game version",
	});
}

/** /servers/<region> (the servers of one region) or /servers/<serverId> (detail). */
export default async function Page({
	params,
	searchParams,
}: {
	params: Promise<{ slug: string }>;
	searchParams: Promise<{ connect?: string }>;
}) {
	const { slug } = await params;
	if (REGION_SLUGS.has(slug)) {
		const { connect } = await searchParams;
		return (
			<ServersPage connect={connect} lobby={ServerLobbyLater} region={slug} />
		);
	}
	if (!OBJECT_ID.test(slug)) {
		notFound();
	}
	const initial = await loadServer(slug);
	if (!initial) {
		notFound();
	}
	const { server } = initial;
	const name = serverName(server);
	const path = serverHref(server);
	return (
		<PageContainer className="max-w-6xl">
			<JsonLd
				data={[
					gameServerNode({
						name,
						online: server.live,
						path,
						playersOnline: server.live ? server.state?.players : null,
					}),
					breadcrumbList([
						{ name: "Servers", path: "/servers" },
						{ name, path },
					]),
				]}
			/>
			<BackLink href="/servers">Servers</BackLink>
			<ServerDetail initial={initial} />
			{runsMachineAttacks(initial.server) ? <MaWeaponBansSection /> : null}
		</PageContainer>
	);
}
