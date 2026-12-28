"use client";

import { Button } from "@hype/ui/components/button";
import dynamic from "next/dynamic";

/*
 * The rating window in a chunk of its own: its form would otherwise be
 * first-load JS of every trade page (bundle budget). Until the chunk is in,
 * the same button holds its place.
 */
export const RateTradeDialog = dynamic(
	() => import("./rate-trade-dialog").then((m) => m.RateTradeDialog),
	{
		loading: () => (
			<Button disabled size="xs" variant="outline">
				Rate this trade
			</Button>
		),
	}
);
