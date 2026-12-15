import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { GiveawayDetailView } from "@/components/casino/giveaway-detail";
import type { GiveawayDetail } from "@/components/casino/types";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";

const ID_RE = /^(?:[a-f0-9]{24}|\d{1,9})$/i;

export async function generateMetadata({
	params,
}: {
	params: Promise<{ id: string }>;
}): Promise<Metadata> {
	const { id } = await params;
	return { title: ID_RE.test(id) ? `Giveaway ${id}` : "Giveaway" };
}

export default async function GiveawayPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	if (!ID_RE.test(id)) {
		notFound();
	}
	const detail = await apiGetForPage<GiveawayDetail>(
		`/api/casino/giveaways/${id}`
	);
	return (
		<PageContainer className="space-y-4">
			<BackLink className="mb-0" href="/arcade/giveaways">
				Giveaways
			</BackLink>
			<GiveawayDetailView initial={detail} />
		</PageContainer>
	);
}
