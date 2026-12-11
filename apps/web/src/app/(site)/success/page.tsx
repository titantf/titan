import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Metadata } from "next";
import Link from "next/link";

import { PageContainer } from "@/components/site/page-header";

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
			<Empty className="rounded-2xl bg-card">
				<EmptyHeader>
					<EmptyTitle>
						<SuccessMoment checkoutId={checkoutId}>
							<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
								Payment received
							</h1>
						</SuccessMoment>
					</EmptyTitle>
					<EmptyDescription className="text-[15px]">
						Thank you! Your purchase is being delivered and will appear on your
						account within a minute. You'll get a notification when it's done.
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent className="flex-row justify-center gap-2">
					<Button nativeButton={false} render={<Link href="/billing" />}>
						View billing
					</Button>
					<Button
						nativeButton={false}
						render={<Link href="/plus" />}
						variant="outline"
					>
						Titan Plus
					</Button>
				</EmptyContent>
				{checkoutId ? (
					<p className="break-all text-muted-foreground text-xs">
						Checkout reference {checkoutId}
					</p>
				) : null}
			</Empty>
		</PageContainer>
	);
}
