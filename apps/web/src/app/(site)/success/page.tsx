import { Button } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";

import { PageContainer, PageHeader } from "@/components/site/page-header";

import { SuccessMoment } from "./success-moment";

export const metadata: Metadata = { title: "Payment successful" };

/** Polar checkout return page (POLAR_SUCCESS_URL). Fulfilment happens via webhook. */
export default async function SuccessPage({
	searchParams,
}: {
	searchParams: Promise<{ checkout_id?: string }>;
}) {
	const { checkout_id: checkoutId } = await searchParams;
	return (
		<PageContainer className="max-w-2xl">
			<PageHeader
				actions={
					<>
						<Button
							nativeButton={false}
							render={<Link href="/plus" />}
							variant="outline"
						>
							Titan+
						</Button>
						<Button nativeButton={false} render={<Link href="/billing" />}>
							View billing
						</Button>
					</>
				}
				description="Thank you! Your purchase is being delivered and will appear on your account within a minute. You'll get a notification when it's done."
				title={
					<SuccessMoment checkoutId={checkoutId}>
						Payment received
					</SuccessMoment>
				}
			/>
			{checkoutId ? (
				<p className="break-all text-muted-foreground text-xs">
					Checkout reference {checkoutId}
				</p>
			) : null}
		</PageContainer>
	);
}
