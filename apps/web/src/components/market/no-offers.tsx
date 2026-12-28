import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Route } from "next";
import Link from "next/link";

import { TRADING_PAGES } from "@/config/trading-pages";
import { useT } from "@/i18n/provider";

export type OfferBox = "received" | "sent" | "history";

/** What an empty box says, and what fills that box. */
const EMPTY_TEXT: Record<OfferBox, { hint: string; title: string }> = {
	history: {
		hint: "Offers that were accepted, declined or that expired show here.",
		title: "You have no trade offer history at this time.",
	},
	received: {
		hint: "Share your trade URL so others can send you offers.",
		title: "You have no received trade offers at this time.",
	},
	sent: {
		hint: "An offer you send waits here until the other player answers.",
		title: "You have no sent trade offers at this time.",
	},
};

/** The next step of each box: only a received offer needs your trade URL. */
const NEXT_STEP: Record<OfferBox, { href: string; label: string } | null> = {
	history: null,
	received: { href: TRADING_PAGES.url.path, label: "Your trade URL" },
	sent: { href: "/trading/new", label: "New trade offer" },
};

/** A box of trade offers with nothing in it. */
export function NoOffers({ box }: { box: OfferBox }) {
	const t = useT();
	const { hint, title } = EMPTY_TEXT[box];
	const next = NEXT_STEP[box];
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>{t(title)}</EmptyTitle>
				<EmptyDescription>{t(hint)}</EmptyDescription>
			</EmptyHeader>
			{next ? (
				<EmptyContent>
					<Button
						className="max-md:h-11"
						nativeButton={false}
						render={<Link href={next.href as Route} />}
						variant="outline"
					>
						{t(next.label)}
					</Button>
				</EmptyContent>
			) : null}
		</Empty>
	);
}
