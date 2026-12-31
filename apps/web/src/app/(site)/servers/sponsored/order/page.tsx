import type { StartupMeta } from "@hype/contracts/support";
import type { Metadata } from "next";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { OrderForm } from "@/components/support/order-form";
import { SupportTabs } from "@/components/support/support-tabs";
import { apiGet } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = pageMetadata({
	description:
		"Order a TF2 server of your own, hosted by Titan: pick the size, the place and the plan. It is set up once the first invoice is paid.",
	// Signed out it only asks for a sign-in.
	noindex: true,
	path: "/servers/sponsored/order",
	title: "Order a sponsored server",
});

export default async function OrderPage() {
	const [meta, me] = await Promise.all([
		// Live prices (#672); null when Alchemy's catalog cannot be read.
		apiGet<StartupMeta>("/api/support/startups/meta").catch(() => null),
		getMe(),
	]);
	return (
		<PageContainer className="max-w-3xl">
			<SupportTabs />
			<PageHeader
				description="Tell us what to host and where. We'll set it up once the first invoice is paid."
				title="Order a server"
			/>
			{me ? (
				<OrderBody meta={meta} userId={me.user.id} />
			) : (
				<SignInRequired description="Sign in with Steam to order a sponsored server." />
			)}
		</PageContainer>
	);
}

function OrderBody({
	meta,
	userId,
}: {
	meta: StartupMeta | null;
	userId: string;
}) {
	if (meta) {
		return <OrderForm meta={meta} userId={userId} />;
	}
	return (
		<p className="text-muted-foreground text-sm">
			Prices are not available right now. Please try again in a few minutes.
		</p>
	);
}
