import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { LockIcon, UserXIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { OfferBuilder } from "@/components/market/offer-builder/offer-builder";
import type { PartnerCheck } from "@/components/market/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGetOrNull } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "New Trade Offer" };

function Message({
	title,
	description,
	icon,
}: {
	title: string;
	description?: string;
	icon?: React.ReactNode;
}) {
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				{icon ? <EmptyMedia variant="icon">{icon}</EmptyMedia> : null}
				<EmptyTitle>{title}</EmptyTitle>
				{description ? (
					<EmptyDescription>{description}</EmptyDescription>
				) : null}
			</EmptyHeader>
			<Link className="text-sm underline" href="/trading">
				Back to trade offers
			</Link>
		</Empty>
	);
}

/** Unknown partner → null (404); other failures reach the error boundary. */
const checkPartner = (partner: string, secret: string) =>
	apiGetOrNull<PartnerCheck>("/api/market/trades/partner", {
		partner,
		secret,
	});

/** Legacy trade?partner=<id>&secret=<key> (trade URL). */
export default async function NewTradePage({
	searchParams,
}: {
	searchParams: Promise<{ partner?: string; secret?: string }>;
}) {
	const { partner, secret } = await searchParams;
	const me = await getMe();
	let body: React.ReactNode;
	if (!me) {
		const query = new URLSearchParams();
		if (partner && secret) {
			query.set("partner", partner);
			query.set("secret", secret);
		}
		body = (
			<SignInRequired
				callbackURL={`/trading/new${query.size > 0 ? `?${query}` : ""}`}
				description="Trade offers are tied to your Steam account."
				title="Sign in to send a trade offer"
			/>
		);
	} else if (partner && secret) {
		const check = await checkPartner(partner, secret);
		if (!check) {
			body = <Message icon={<UserXIcon />} title="This user does not exist." />;
		} else if (check.status === "self") {
			body = <Message title="You cannot trade with yourself." />;
		} else if (check.status === "mismatch") {
			body = (
				<Message
					description="Ask your partner for their current trade URL."
					title="The secret key provided does not match."
				/>
			);
		} else if (check.status === "private") {
			body = (
				<Message
					icon={<LockIcon />}
					title={`${check.partner.name}'s inventory is set to private.`}
				/>
			);
		} else {
			return (
				<PageContainer>
					<PageHeader
						description="Pick what each side gives. Nothing is held until your partner accepts."
						title={`Trading with ${check.partner.name}`}
					/>
					<OfferBuilder
						partner={check.partner}
						partnerRef={partner}
						secret={secret}
					/>
				</PageContainer>
			);
		}
	} else {
		body = (
			<Message
				description="Open a player's trade URL to start an offer."
				title="No trade partner selected."
			/>
		);
	}
	return (
		<PageContainer>
			<PageHeader title="New trade offer" />
			{body}
		</PageContainer>
	);
}
