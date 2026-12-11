import type { Metadata } from "next";

import { MyMarketOrders } from "@/components/market/orders/my-market-orders";
import type { OrdersView } from "@/components/market/orders/views";
import { ORDER_VIEWS } from "@/components/market/orders/views";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Your Marketplace buy orders, the credits they hold, and what you bought and sold.",
	title: "Your orders · Marketplace",
};

export default async function MarketOrdersPage({
	searchParams,
}: {
	searchParams: Promise<{ view?: string }>;
}) {
	const { view: raw } = await searchParams;
	const view: OrdersView =
		ORDER_VIEWS.find((v) => v.value === raw)?.value ?? "open";
	const me = await getMe();
	return (
		<PageContainer>
			<PageHeader
				description="Buy orders hold their credits until they fill, you cancel them or they expire. Everything you bought and sold on the Marketplace is listed here too."
				title="Your orders"
			/>
			{me ? (
				<MyMarketOrders view={view} />
			) : (
				<SignInRequired
					callbackURL={`/market/orders?view=${view}`}
					description="Buy orders and your sales history belong to your account."
				/>
			)}
		</PageContainer>
	);
}
