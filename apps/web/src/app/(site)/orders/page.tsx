import type { Metadata } from "next";

import { OrdersView } from "@/components/commerce/orders-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { sectionImage } from "@/lib/og/sections";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description: "Your gem orders on titan.tf and how far each of them is.",
	image: sectionImage("shop"),
	path: "/orders",
	title: "Orders",
});

export default async function OrdersPage({
	searchParams,
}: {
	searchParams: Promise<{ q?: string }>;
}) {
	const { q = "" } = await searchParams;
	return (
		<RequireSignIn
			callbackURL="/orders"
			description="Sign in with Steam to see your gem orders and their status."
			title="Orders"
		>
			<OrdersView query={q} />
		</RequireSignIn>
	);
}
