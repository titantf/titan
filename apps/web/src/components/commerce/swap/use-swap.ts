"use client";

// What the swap card knows (#1734): the pair in the address, what the site
// offers, the player's open trade, and the amount typed for each pair.

import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { useIsMinor } from "@/components/age/use-minor";
import {
	orderWay,
	useSavedOrderWay,
} from "@/components/tradebot/panel/saved-order-way";
import { useBotConfig } from "@/components/tradebot/panel/use-bot-config";
import { useBotOrder } from "@/components/tradebot/panel/use-bot-order";
import { api } from "@/lib/api-client";

import { useDesk } from "../exchange/metal-desk";
import type { CommerceMeta, ExchangeOverview, PlusPage } from "../types";
import { afterGain, needAmount, wayFor } from "./need";
import { shownOrder, tradePairs } from "./open-trade";
import {
	DEFAULT_PAIR,
	isItemsForGems,
	isOffered,
	needFromAddress,
	offeredPairs,
	type Pair,
	pairFromAddress,
	pairKey,
	swapHref,
} from "./pairs";
import { type SwapFacts, startAmount, swapQuote, tradeTerms } from "./quote";

/** The rates of Steam trades and the player's one open order. */
function useTrades() {
	const config = useBotConfig();
	const bot = useBotOrder();
	const savedWay = useSavedOrderWay();
	// Orders that staff check: without a bot, or from before it.
	const desk = useDesk();
	const byBot = config.data?.mode === "bot";
	const failed =
		bot.error ??
		(config.data ? null : config.error) ??
		(byBot || desk.data ? null : desk.error);
	const shown = shownOrder(bot.order);
	return {
		...tradePairs(shown, desk.data?.order ?? null),
		bot,
		config: config.data,
		desk: desk.data,
		failed,
		loading:
			!failed && (bot.isPending || !config.data || !(byBot || desk.data)),
		retry: () => {
			config.refetch();
			bot.refetch();
			desk.refetch();
		},
		/** Neither order is known yet. */
		settling: bot.isPending || desk.isPending,
		shown,
		terms: tradeTerms(config.data, desk.data),
		/** Who makes the Steam offer of the next order. */
		way: orderWay(savedWay, config.data?.botSendsOffers ?? false),
	};
}

export function useSwap(data: ExchangeOverview, meta: CommerceMeta) {
	const params = useSearchParams();
	const router = useRouter();
	// Card payments are 18+: hidden for a player who said they are under 18.
	const minor = useIsMinor();
	const trades = useTrades();
	const plus = useQuery({
		queryFn: () => api.get<PlusPage>("/api/commerce/plus"),
		queryKey: ["commerce", "plus"],
	});
	// Kept for each pair, also while the trade URL is saved.
	const [amounts, setAmounts] = useState<Record<string, string>>({});

	const { config, terms } = trades;
	const asked = pairFromAddress(params.get("pay"), params.get("get"));
	const kind = asked.pair?.kind;
	// An exchange the address asks for stays, with the reason it is closed.
	const offered = offeredPairs({
		cards: !minor && (meta.checkout.exchange || kind === "card"),
		keysForGems:
			(terms?.rates.maxKeys ?? 0) > 0 ||
			(asked.pair?.pay === "keys" && asked.pair.get === "gems"),
		trades:
			Boolean(meta.tradeUrl) || config?.mode !== "manual" || kind === "trade",
	});
	const wanted = asked.pair ?? trades.orderPair;
	const pair = wanted && isOffered(wanted, offered) ? wanted : DEFAULT_PAIR;

	const facts: SwapFacts = {
		cards: meta.checkout.exchange,
		gemCreditCents: meta.sellGemCreditCents,
		gems: data.wallets.gems,
		lifetime: Boolean(plus.data?.status?.lifetime),
		stock: data.stock,
		trade: terms,
	};
	const key = pairKey(pair);
	// What something the player wants to buy still costs them (#2057).
	const need = needFromAddress(params.get("need"), params.get("back"));
	const raw =
		amounts[key] ??
		(need && needAmount(pair, need, facts)) ??
		startAmount(pair, facts);
	const setRaw = (next: string) =>
		setAmounts((all) => ({ ...all, [key]: next }));
	return {
		/** Gems became `cents`: back to the purchase once it can be paid. */
		converted: (cents: number) => {
			const left = need && afterGain(need, "credits", cents);
			if (need?.back && !left) {
				// In place of the exchange: Back from there leads past it.
				router.replace(need.back as Route);
				return;
			}
			if (need) {
				window.history.replaceState(null, "", swapHref(pair, left));
			}
			if (left) {
				// Start again on what is still missing.
				setAmounts(({ [key]: _done, ...others }) => others);
			} else {
				setRaw("");
			}
		},
		facts,
		firstTime: Boolean(plus.data?.status?.firstTimeOffer),
		/** The address asks for items that gems buy on Withdraw items. */
		itemsAsked: isItemsForGems(params.get("pay"), params.get("get")),
		need,
		/** Why the address shows another exchange than it asks for. */
		note: asked.note,
		offered,
		/** Another exchange that covers the need when this one can't. */
		otherWay: need && wayFor(pair, need, offered, facts),
		pair,
		quote: swapQuote(pair, raw, facts),
		raw,
		setPair: (next: Pair) =>
			window.history.replaceState(null, "", swapHref(next, need)),
		setRaw,
		/** Without a pair in the address the open order picks it. */
		settling: !asked.pair && trades.settling,
		trades,
	};
}
export type Swap = ReturnType<typeof useSwap>;
