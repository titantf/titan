"use client";

import {
	COLOURED_GEM_CHANGE_RATE,
	COLOURED_GEMS,
	GEM_COLOURS,
} from "@hype/contracts/coloured-gem-rules";
import type { Route } from "next";

import { CurrencyIcon } from "@/components/core/currency-icon";
import { BANK_PAGES } from "@/config/bank-pages";
import { countLabel } from "@/lib/format";
import type { Me } from "@/lib/types";

import type { PocketCard } from "../wallet/pocket-wallet";
import { CardFace } from "../wallet/wallet-card-body";
import { GemCounts } from "./gem-counts";
import { gemsOf } from "./gem-math";
import { useColouredGems } from "./use-coloured-gems";
import "@/pocket-wallet.css";

/** Shown while a figure is still loading or could not be read. */
const NONE = "—";
const LIMIT = GEM_COLOURS.reduce(
	(sum, colour) => sum + COLOURED_GEMS[colour].dailyLimit,
	0
);

/** The coloured gems (#184): the four balances and what today still pays. */
export function useColouredGemCard(
	me: Me | null | undefined,
	onNavigate?: () => void
): PocketCard {
	const { data } = useColouredGems(Boolean(me));
	const known = !me || Boolean(data);
	const rows = GEM_COLOURS.map((colour) => ({
		colour,
		currency: COLOURED_GEMS[colour].currency,
		...gemsOf(data, colour),
	}));
	const total = rows.reduce((sum, row) => sum + row.balance, 0);
	const today = rows.reduce((sum, row) => sum + row.earnedToday, 0);
	const shown = known ? total : NONE;
	const full = known
		? rows.map((row) => countLabel(row.balance, `${row.colour} gem`)).join(", ")
		: "loading";
	return {
		body: (
			<CardFace
				actions={[
					{ href: BANK_PAGES.colouredGems.path as Route, label: "Spend" },
				]}
				amount={known ? <GemCounts rows={rows} /> : NONE}
				amountFull={full}
				meter={{
					label: "Earned today of the daily limits",
					ratio: today / LIMIT,
					text: `${today} of ${LIMIT} gems earned today`,
				}}
				note={`${COLOURED_GEM_CHANGE_RATE} of one colour = 1 of another`}
				onNavigate={onNavigate}
				stats={[
					{
						label: "Today",
						title: "Earned since 00:00 UTC",
						tone: today > 0 ? "up" : "flat",
						value: known ? `+${today}` : NONE,
					},
					{
						label: "Left today",
						value: known ? Math.max(0, LIMIT - today) : NONE,
					},
					{ label: "All colours", value: shown },
				]}
			/>
		),
		color: "#3d4757",
		head: (
			<>
				<CurrencyIcon className="pw-icon" currency="redgems" />
				<span className="pw-name">Coloured gems</span>
				<span className="pw-short" title={full}>
					{shown}
				</span>
			</>
		),
		id: "coloured-gems",
		name: "Coloured gems",
		summary: `Coloured gems card, ${full}`,
	};
}
