"use client";

import { plainText, shownName } from "@hype/contracts/colour-codes";
import { SHINY_LABEL } from "@hype/contracts/shiny";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { ItemTile } from "@/components/items/item-tile";
import type { Listing } from "@/components/market/types";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { BlockBody } from "./block-state";
import { givenFor, NO_PICKS, picksFor } from "./trade-picks";
import type { TradeOptions } from "./types";

type Want = TradeOptions["wants"][number];

/** The viewer's copies of one wanted item as toggles: pick exactly `quantity`. */
function CopyPicker({
	want,
	given,
	onChange,
}: {
	want: Want;
	given: string[];
	onChange: (ids: string[]) => void;
}) {
	const t = useT();
	const toggle = (id: string) => {
		if (given.includes(id)) {
			onChange(given.filter((g) => g !== id));
		} else if (given.length < want.quantity) {
			onChange([...given, id]);
		} else {
			// Full: the new pick replaces the oldest one.
			onChange([...given.slice(1), id]);
		}
	};
	return (
		<ul className="flex flex-wrap gap-2">
			{want.copies.map((copy, index) => {
				const on = given.includes(copy.inventoryItemId);
				const note = [
					copy.equipped ? t("equipped") : null,
					copy.favourite ? t("favourite") : null,
					copy.shiny ? SHINY_LABEL : null,
					copy.unusual ? "Unusual" : null,
				]
					.filter(Boolean)
					.join(", ");
				return (
					<li key={copy.inventoryItemId}>
						<button
							aria-label={[t("Copy {number}", { number: index + 1 }), note]
								.filter(Boolean)
								.join(", ")}
							aria-pressed={on}
							className={cn(
								"flex flex-col items-center gap-0.5 rounded-lg p-1 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
								on ? "bg-brand/20" : "bg-tint hover:bg-tint-strong"
							)}
							onClick={() => toggle(copy.inventoryItemId)}
							type="button"
						>
							<ItemTile
								copyId={copy.inventoryItemId}
								item={{ ...want.item, ...copy }}
								size={40}
								tooltip={false}
							/>
							<span className={on ? "font-semibold" : "text-muted-foreground"}>
								{on ? t("Giving") : note || t("Keep")}
							</span>
						</button>
					</li>
				);
			})}
		</ul>
	);
}

/**
 * "Trade for it": lists exactly what leaves the viewer's inventory and what
 * arrives before they confirm. Every copy they own of a wanted item is shown
 * with its own details, and they choose which ones go; the default never takes
 * an equipped, favourited, Unusual or Shiny copy.
 */
export function TradeForItDialog({
	listing,
	onOpenChange,
	pending,
	onConfirm,
}: {
	/** The listing to trade for; null closes the dialog. */
	listing: Listing | null;
	onOpenChange: (open: boolean) => void;
	pending: boolean;
	onConfirm: (listing: Listing, give: string[]) => void;
}) {
	const t = useT();
	// This window stays mounted: what was picked for one listing must not go
	// along with the next one.
	const [kept, setKept] = useState(NO_PICKS);
	const listingId = listing?.id ?? null;
	const picks = picksFor(kept, listingId);
	const options = useQuery({
		enabled: Boolean(listing),
		queryFn: () =>
			api.get<TradeOptions>(`/api/market/listings/${listing?.id}/trade`),
		queryKey: [...MARKET_KEY, "trade-options", listing?.id],
		staleTime: 0,
	});
	const name = listing?.item
		? `${listing.item.quality} ${plainText(listing.item.name)}`
		: t("this item");

	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					setKept(NO_PICKS);
				}
				onOpenChange(open);
			}}
			open={Boolean(listing)}
		>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>{t("Trade for {name}?", { name })}</DialogTitle>
					<DialogDescription>
						{t(
							"A listing is instant and at a fixed price: the items below leave your inventory, and the {name} is yours at once. This cannot be undone.",
							{ name }
						)}
					</DialogDescription>
				</DialogHeader>
				<BlockBody
					block={{
						data: listing ? options.data : undefined,
						error: options.error,
						retry: () => {
							options.refetch();
						},
					}}
					title={t("Couldn't load what this trade takes")}
				>
					{(data) => {
						const give = data.wants.flatMap((w) => givenFor(w, picks));
						const complete = data.wants.every(
							(w) => givenFor(w, picks).length === w.quantity
						);
						return (
							<div className="space-y-3">
								<section className="space-y-2 rounded-xl bg-muted px-3 py-2.5">
									<h3 className="font-semibold text-sm">{t("You give")}</h3>
									{data.wants.map((want) => {
										const given = givenFor(want, picks);
										return (
											<div className="space-y-1.5" key={want.item.id}>
												<p className="text-sm">
													{countLabel(want.quantity, "copy", "copies")} of{" "}
													<span className="font-medium">
														{want.item.quality}{" "}
														<ColouredText text={shownName(want.item)} />
													</span>
													<span className="text-muted-foreground">
														{" "}
														(you have {want.copies.length})
													</span>
												</p>
												{want.copies.length > 0 ? (
													<CopyPicker
														given={given}
														onChange={(ids) =>
															setKept({
																byItem: { ...picks, [want.item.id]: ids },
																listingId,
															})
														}
														want={want}
													/>
												) : null}
												{given.length < want.quantity ? (
													<p className="text-destructive text-xs" role="alert">
														{want.copies.length < want.quantity
															? t("You need {count} more.", {
																	count: want.quantity - want.copies.length,
																})
															: t(
																	"Pick {count} more. Equipped, favourited, Unusual and Shiny copies are only given when you pick them.",
																	{ count: want.quantity - given.length }
																)}
													</p>
												) : null}
											</div>
										);
									})}
									{data.credits > 0 ? (
										<p className="text-sm">
											<CurrencyAmount
												amount={data.credits}
												className="font-semibold"
												currency="credits"
											/>{" "}
											from your balance
										</p>
									) : null}
								</section>
								<section className="flex items-center gap-3 rounded-xl bg-brand/15 px-3 py-2.5">
									<ItemTile item={listing?.item ?? null} size={48} />
									<div className="min-w-0 text-sm">
										<h3 className="font-semibold">{t("You get")}</h3>
										<p className="truncate">
											{name} from {listing?.seller.name}
										</p>
									</div>
								</section>
								<DialogFooter>
									<Button
										busy={pending}
										disabled={!(complete && data.canFulfil)}
										onClick={() => {
											if (listing) {
												onConfirm(listing, give);
											}
										}}
									>
										{pending ? t("Trading…") : t("Trade for it")}
									</Button>
								</DialogFooter>
							</div>
						);
					}}
				</BlockBody>
			</DialogContent>
		</Dialog>
	);
}
