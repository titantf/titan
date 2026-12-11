import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ServerDetailResponse } from "@/components/servers/server-detail";
import { ServerDetail } from "@/components/servers/server-detail";
import { ServersPage } from "@/components/servers/servers-page";
import { REGION_SLUGS } from "@/components/servers/utils";
import { PageContainer } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";

const OBJECT_ID = /^[a-f0-9]{24}$/iu;

export async function generateMetadata({
	params,
}: {
	params: Promise<{ slug: string }>;
}): Promise<Metadata> {
	const { slug } = await params;
	return { title: REGION_SLUGS.has(slug) ? `Servers (${slug})` : "Server" };
}

/** /servers/<region> (legacy region filter) or /servers/<serverId> (detail). */
export default async function Page({
	params,
	searchParams,
}: {
	params: Promise<{ slug: string }>;
	searchParams: Promise<{ connect?: string; place?: string; view?: string }>;
}) {
	const { slug } = await params;
	if (REGION_SLUGS.has(slug)) {
		const { connect, place, view } = await searchParams;
		return (
			<ServersPage connect={connect} place={place} region={slug} view={view} />
		);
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
			<ServerDetail initial={initial} />
		</PageContainer>
	);
}
