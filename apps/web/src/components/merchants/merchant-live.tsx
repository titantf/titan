"use client";

// The merchants on their pages' live data. Loaded on demand by
// merchants.tsx, with the 3D stage and merchants.json, so none of it is in a
// page's first load.

import { merchantById } from "@hype/contracts/merchants";
import { useState } from "react";

import { useMe } from "@/hooks/use-me";

import {
	bankNews,
	contractsNews,
	marketNews,
	supplyNews,
} from "./merchant-events";
import {
	useBankFeed,
	useContractsFeed,
	useMarketFeed,
	useSupplyFeed,
} from "./merchant-feeds";
import { readMemory } from "./merchant-memory";
import { MerchantScene } from "./merchant-scene";

const QUARTERMASTER = merchantById("quartermaster");
const BROKER = merchantById("broker");
const HANDLER = merchantById("handler");
const VAULTKEEPER = merchantById("vaultkeeper");

export function QuartermasterLive() {
	const page = useSupplyFeed();
	return (
		<MerchantScene
			merchant={QUARTERMASTER}
			news={page ? supplyNews(page) : null}
		/>
	);
}

export function BrokerLive() {
	const pulse = useMarketFeed();
	return (
		<MerchantScene merchant={BROKER} news={pulse ? marketNews(pulse) : null} />
	);
}

export function HandlerLive() {
	const hub = useContractsFeed();
	// The contracts he told about before this visit are not new any more.
	const [seen] = useState(() => new Set(readMemory("handler").seen));
	return (
		<MerchantScene
			merchant={HANDLER}
			news={hub ? contractsNews(hub, seen) : null}
		/>
	);
}

export function VaultkeeperLive() {
	const { data: me } = useMe();
	const bank = useBankFeed();
	// `me` is null for a visitor and undefined while it loads.
	const facts = me === null ? null : bank;
	return (
		<MerchantScene
			merchant={VAULTKEEPER}
			news={facts === undefined ? null : bankNews(facts)}
		/>
	);
}
