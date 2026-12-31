import type {
	LiveTrade,
	LiveTradeInventory,
} from "@hype/contracts/live-trades";

import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LiveTradeTable } from "@/components/market/live-trade/live-trade-table";
import { liveTradesOpen } from "@/components/market/live-trade/open";
import { liveTradePath } from "@/components/market/live-trade/paths";
import { PageContainer } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGetForPage } from "@/lib/api";
import { NOINDEX } from "@/lib/seo";
import { getMe } from "@/lib/session";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

export const metadata: Metadata = { ...NOINDEX, title: "Live trade" };

/** One live trade (#535), for its two players only. */
export default async function LiveTradePage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const [{ id }, open, me] = await Promise.all([
		params,
		liveTradesOpen(),
		getMe(),
	]);
	if (!(open && OBJECT_ID_RE.test(id))) {
		notFound();
	}
	const callbackURL = liveTradePath(id);
	if (!me) {
		return (
			<PageContainer>
				<SignInRequired
					callbackURL={callbackURL}
					description="Only the two players at the table can see a live trade."
					title="Sign in to trade live"
				/>
			</PageContainer>
		);
	}
	const [table, inventory] = await Promise.all([
		apiGetForPage<LiveTrade>(`/api/market/live-trades/${id}`, undefined, {
			callbackURL,
		}),
		apiGetForPage<LiveTradeInventory>(
			"/api/market/live-trades/inventory",
			undefined,
			{ callbackURL }
		),
	]);
	return <LiveTradeTable inventory={inventory} key={id} table={table} />;
}
