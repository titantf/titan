import { Button } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";

import { TradingCards } from "@/components/inventory/trading-cards";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import type { PageSearchParams } from "@/lib/search-query";
import { searchQueryOf } from "@/lib/search-query";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Collect full sets of trading cards and craft them into supply crates.",
	title: "Trading Cards",
};

export default async function TradingCardsPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const [me, params] = await Promise.all([getMe(), searchParams]);
	return (
		<PageContainer>
			<PageHeader
				actions={
					<Button
						nativeButton={false}
						render={<Link href="/chemistry" />}
						variant="outline"
					>
						Chemistry Sets
					</Button>
				}
				description="Collect a full set and craft it to receive a supply crate. Cards are obtained from supply drops, supply chests, playing, or trading."
				title="Trading Cards"
			/>
			{me ? (
				<TradingCards query={searchQueryOf(params)} />
			) : (
				<SignInRequired
					callbackURL="/inventory/cards"
					description="Sign in to see your trading cards."
				/>
			)}
		</PageContainer>
	);
}
