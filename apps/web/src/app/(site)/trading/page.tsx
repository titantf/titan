import type { Metadata } from "next";
import type { TradingView } from "@/components/market/trading-views";
import {
	OffersList,
	TradeFaq,
	TradeUrlCard,
	TradingNav,
} from "@/components/market/trading-views";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description: "Trade items, credits and gems with other players.",
	title: "Trade Offers",
};

const VIEWS = new Set<TradingView>([
	"received",
	"sent",
	"history",
	"url",
	"faq",
]);

export default async function TradingPage({
	searchParams,
}: {
	searchParams: Promise<{ view?: string }>;
}) {
	const { view: raw } = await searchParams;
	const view: TradingView = VIEWS.has(raw as TradingView)
		? (raw as TradingView)
		: "received";
	const me = await getMe();

	return (
		<PageContainer>
			<PageHeader
				description="Send and receive offers of items, credits and gems. Offers expire after 2 weeks."
				title="Trade Offers"
			/>
			{me ? (
				<div className="grid grid-cols-1 gap-4 md:grid-cols-[12rem_minmax(0,1fr)]">
					<aside className="min-w-0">
						<TradingNav view={view} />
					</aside>
					<div className="min-w-0">
						{view === "url" ? <TradeUrlCard /> : null}
						{view === "faq" ? <TradeFaq /> : null}
						{view === "received" || view === "sent" || view === "history" ? (
							<OffersList box={view} />
						) : null}
					</div>
				</div>
			) : (
				<SignInRequired
					callbackURL={`/trading?view=${view}`}
					description="Trade offers are tied to your Steam account."
					title="Sign in to trade"
				/>
			)}
		</PageContainer>
	);
}
