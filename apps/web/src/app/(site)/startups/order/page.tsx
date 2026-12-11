import type { StartupMeta } from "@hype/contracts/support";
import type { Metadata } from "next";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { OrderForm } from "@/components/support/order-form";
import { SupportTabs } from "@/components/support/support-tabs";
import { apiGet } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description: "Place a new order for a sponsored server.",
	title: "New Sponsored Server",
};

export default async function OrderPage() {
	const [meta, me] = await Promise.all([
		apiGet<StartupMeta>("/api/support/startups/meta"),
		getMe(),
	]);
	return (
		<PageContainer className="max-w-3xl">
			<SupportTabs />
			<PageHeader
				description="Tell us what to host and where. We'll set it up once the first invoice is paid."
				title="Create"
			/>
			{me ? (
				<OrderForm meta={meta} />
			) : (
				<SignInRequired description="Sign in with Steam to order a sponsored server." />
			)}
		</PageContainer>
	);
}
