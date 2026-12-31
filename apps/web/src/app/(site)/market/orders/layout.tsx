import { Button } from "@hype/ui/components/button";
import Link from "next/link";
import type { ReactNode } from "react";
import { MarketTabs } from "@/components/market/browse/market-tabs";
import { MyOrdersHead } from "@/components/market/orders/my-market-orders";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SectionCount } from "@/components/site/section-count";
import { getT, messagesFor } from "@/i18n/server";
import { translate } from "@/i18n/translate";
import { getMe } from "@/lib/session";

/**
 * Around the four lists of a player's orders (components/market/orders/views.ts):
 * the header, the held credits and the buttons stay while the list changes.
 */
export default async function MarketOrdersLayout({
	children,
}: {
	children: ReactNode;
}) {
	const [me, market, t] = await Promise.all([
		getMe(),
		messagesFor("market"),
		getT(),
	]);
	return (
		<PageContainer>
			<MarketTabs />
			<PageHeader
				actions={
					me ? (
						<Button
							nativeButton={false}
							render={<Link href="/trading" />}
							variant="outline"
						>
							{t("Trade offers")}
							<SectionCount sections={["offers", "answers"]} />
						</Button>
					) : undefined
				}
				description={translate(
					market,
					"Buy orders hold their credits until they fill, you cancel them or they expire. What you bought and sold on the Market is listed here too, except bundles."
				)}
				title={t("Your orders")}
			/>
			{me ? (
				<div className="space-y-4">
					<MyOrdersHead />
					{children}
				</div>
			) : (
				children
			)}
		</PageContainer>
	);
}
