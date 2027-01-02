"use client";

// What a trader does with their own trade: bump it back to the top (once
// per cooldown), have it bumped by itself with Titan+, and close it, saying
// where it sold if they like.

import { BUMP_COOLDOWN_MS, type Listing } from "@hype/contracts/tf2-trading";
import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
	AutoBumpSwitch,
	useMinutesUntil,
} from "@/components/market/posts/auto-bump";
import { SoldDialog } from "@/components/market/posts/sold-dialog";
import {
	changeRows,
	instantView,
	instantViews,
	useInstantSave,
} from "@/lib/instant-save";
import { setAutoBump } from "@/lib/tf2/trading";

import { tradeError } from "./trade-errors";
import { useTradeActions } from "./use-trade-actions";
import {
	refreshTrades,
	TRADES_KEY,
	tradeKey,
	useTradeUsage,
} from "./use-trades";

/** When the cooldown since the last bump has passed. */
const nextBumpAt = ({ bumpedAt }: Listing) =>
	new Date(Date.parse(bumpedAt) + BUMP_COOLDOWN_MS).toISOString();

function OpenTradeAutoBump({ listing }: { listing: Listing }) {
	const client = useQueryClient();
	const usage = useTradeUsage();
	const { id } = listing;
	const bumped = (row: Listing, on: boolean): Listing => ({
		...row,
		autoBump: on ? "on" : undefined,
	});
	const save = useInstantSave<boolean, Listing>({
		failed: () => "Auto-bump was not changed",
		reason: (error) => tradeError(error, "Try again."),
		refresh: () => refreshTrades(client),
		save: (on) => setAutoBump(id, on),
		scope: [...tradeKey(id), "auto-bump"],
		views: () => [
			instantView<Listing, boolean>({ queryKey: tradeKey(id), show: bumped }),
			...instantViews<unknown, boolean>(client, [...TRADES_KEY, "mine"], {
				show: (data, on) =>
					changeRows<Listing, unknown>(
						data,
						(row) => row.id === id,
						(row) => bumped(row, on)
					),
			}),
		],
	});
	return (
		<AutoBumpSwitch
			nextBumpAt={nextBumpAt(listing)}
			onChange={(on) => save.mutate(on)}
			plus={usage.data?.plus}
			state={listing.autoBump}
		/>
	);
}

/** The Titan+ auto-bump switch of your own trade; nothing on a closed or hidden one. */
export function TradeAutoBump({ listing }: { listing: Listing }) {
	return listing.status === "closed" || listing.hidden ? null : (
		<OpenTradeAutoBump listing={listing} />
	);
}

export function TradeOwnerActions({ listing }: { listing: Listing }) {
	const [closing, setClosing] = useState(false);
	const wait = useMinutesUntil(nextBumpAt(listing));
	const { bump, close } = useTradeActions(listing);
	if (listing.status === "closed") {
		return null;
	}
	return (
		<>
			{listing.hidden ? null : (
				<Button
					busy={bump.isPending}
					disabled={wait !== 0}
					onClick={() => bump.mutate()}
					size="sm"
				>
					{wait ? `Bump again in ${wait} min` : "Bump"}
				</Button>
			)}
			<Button
				busy={close.isPending}
				onClick={() => setClosing(true)}
				size="sm"
				variant="outline"
			>
				Close
			</Button>
			<SoldDialog
				onAnswer={(answer) => close.mutateAsync(answer)}
				onOpenChange={setClosing}
				open={closing}
				title="Close this trade?"
			/>
		</>
	);
}
