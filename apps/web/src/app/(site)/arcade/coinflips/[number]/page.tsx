import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CoinflipView } from "@/components/coinflip/coinflip-view";
import type { CoinflipDetail } from "@/components/coinflip/types";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";

interface Props {
	params: Promise<{ number: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { number } = await params;
	return { title: `Coinflip #${number}` };
}

export default async function CoinflipPage({ params }: Props) {
	const number = Number((await params).number);
	if (!(Number.isSafeInteger(number) && number > 0)) {
		notFound();
	}
	const cf = await apiGetForPage<CoinflipDetail>(
		`/api/coinflip/coinflips/${number}`
	);
	return (
		<PageContainer className="max-w-4xl">
			<BackLink href="/arcade/coinflips">Coinflips</BackLink>
			<PageHeader title={`Coinflip #${number}`} />
			<CoinflipView initial={cf} number={number} />
		</PageContainer>
	);
}
