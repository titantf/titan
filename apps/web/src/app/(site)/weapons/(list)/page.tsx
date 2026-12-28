import {
	WEAPONDEX_PATH,
	type WeaponDexFoundResponse,
} from "@hype/contracts/weapons/dex";
import type { Metadata } from "next";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { loadWeapondex } from "@/components/weapons/weapondex/dex-cards";
import {
	parseWeaponFilters,
	weapondexHref,
} from "@/components/weapons/weapondex/dex-list";
import { Weapondex } from "@/components/weapons/weapondex/weapondex";
import { apiGet } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

import { WEAPONDEX_ABOUT } from "./about";

interface Props {
	searchParams: Promise<PageSearchParams>;
}

const SEO = {
	description:
		"The Weapondex: every weapon on titan.tf, who carries it, the finds, chests and mission robots it comes from, and the tiers it can have.",
	path: WEAPONDEX_PATH,
	title: "Weapondex",
};

/** Search engines keep the plain list, not each filter of it. */
export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const href = weapondexHref(parseWeaponFilters(await searchParams));
	return pageMetadata({ ...SEO, noindex: href !== WEAPONDEX_PATH });
}

/** Every weapon once (#4586). */
export default async function WeapondexPage({ searchParams }: Props) {
	const [params, list, me] = await Promise.all([
		searchParams,
		loadWeapondex(),
		getMe(),
	]);
	// A failure leaves it to the client, which offers to try again.
	const found = me
		? await apiGet<WeaponDexFoundResponse>("/api/weapons/found").catch(
				() => undefined
			)
		: undefined;
	return (
		<PageContainer className="max-w-7xl">
			<JsonLd
				data={breadcrumbList([{ name: "Weapondex", path: WEAPONDEX_PATH }])}
			/>
			<PageHeader description={WEAPONDEX_ABOUT} title="Weapondex" />
			<Weapondex
				found={found}
				initialFilters={parseWeaponFilters(params)}
				list={list ?? undefined}
				signedIn={Boolean(me)}
			/>
		</PageContainer>
	);
}
