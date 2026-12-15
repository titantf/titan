import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
	ServerDetail,
	type ServerDetailResponse,
} from "@/components/servers/server-detail";
import { ServersPage } from "@/components/servers/servers-page";
import { REGION_SLUGS, regionPlace } from "@/components/servers/utils";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";

const OBJECT_ID = /^[a-f0-9]{24}$/i;

export async function generateMetadata({
	params,
}: {
	params: Promise<{ slug: string }>;
}): Promise<Metadata> {
	const { slug } = await params;
	if (!REGION_SLUGS.has(slug)) {
		return { title: "Server" };
	}
	const place = regionPlace(slug);
	return { title: place ? `Servers in ${place}` : "Servers by game version" };
}

/** /servers/<region> (legacy region filter) or /servers/<serverId> (detail). */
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
		return <ServersPage connect={connect} region={slug} />;
	}
	if (!OBJECT_ID.test(slug)) {
		notFound();
	}
	const initial = await apiGetOrNull<ServerDetailResponse>(
		`/api/servers/${slug}`
	);
	if (!initial) {
		notFound();
	}
	return (
		<PageContainer className="max-w-6xl">
			<BackLink href="/servers">Servers</BackLink>
			<ServerDetail initial={initial} />
		</PageContainer>
	);
}
