import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { PreviewOptions } from "@/components/market/auctions/auctions-preview";
import { AuctionsPreview } from "@/components/market/auctions/auctions-preview";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Auctions preview",
};

const pick = <T extends string>(
	value: string | undefined,
	allowed: readonly T[],
	fallback: T
): T => allowed.find((option) => option === value) ?? fallback;

/**
 * Dev only: the auction house and the stall shelves on sample data (no API
 * call), for screenshots and design review. Without `id` it is the
 * Marketplace page on its "Auctions" tab (`?scope=bids|mine`, `?shelves=
 * full|over|cap|roomy`, `?sell=fixed|auction` opens the sell dialog); with
 * `?view=auction&id=closing` (or leading, watching, seller, no-bids, won,
 * lost, sold, unsold…) it is one auction. `?viewer=guest` is a visitor,
 * `?viewer=poor` a player short of credits. Production answers 404.
 */
export default async function AuctionsPreviewPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | undefined>>;
}) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const params = await searchParams;
	const options: PreviewOptions = {
		id: params.view === "auction" ? (params.id ?? "closing") : undefined,
		scope: pick(params.scope, ["all", "bids", "mine"] as const, "all"),
		sell: params.sell
			? pick(params.sell, ["fixed", "auction"] as const, "fixed")
			: undefined,
		shelves: pick(
			params.shelves,
			["default", "full", "over", "cap", "roomy"] as const,
			"default"
		),
		viewer: pick(params.viewer, ["member", "guest", "poor"] as const, "member"),
	};
	// One clock for the server render and the browser, so both draw the same
	// countdown; the browser then counts on from it.
	return <AuctionsPreview now={Date.now()} options={options} />;
}
