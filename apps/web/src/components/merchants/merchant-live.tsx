"use client";

// The merchants on their pages' live data. Loaded on demand by
// merchants.tsx, with the 3D stage and merchants.json, so none of it is in a
// page's first load.

import { merchantById } from "@hype/contracts/merchants";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { useMe } from "@/hooks/use-me";

import {
	campaignNews,
	communityNews,
	contractsNews,
	dailyNews,
	mineNews,
	teamNews,
	workshopNews,
} from "./handler-news";
import { type HandlerTopic, handlerTopic } from "./handler-topics";
import {
	bankNews,
	type MerchantNews,
	marketNews,
	supplyNews,
} from "./merchant-events";
import {
	useBankFeed,
	useCampaignFeed,
	useContractsFeed,
	useHandlerFact,
	useMarketFeed,
	useSupplyFeed,
	useTeamFeed,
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

/** What he can say about each contracts page; null until its data is in. */
function useHandlerNews(): Record<HandlerTopic, MerchantNews[] | null> {
	const { data: me } = useMe();
	const hub = useContractsFeed();
	// `me` is null for a visitor, whose Campaign tab has no data to wait for.
	const campaigns = useCampaignFeed();
	const viewed = me === null ? null : campaigns;
	const team = useTeamFeed();
	const community = useHandlerFact("community");
	const workshop = useHandlerFact("workshop");
	const mine = useHandlerFact("mine");
	// The contracts he told about before this visit are not new any more.
	const [seen] = useState(() => new Set(readMemory("handler").seen));
	return {
		bounties: hub ? contractsNews(hub, seen) : null,
		campaign: viewed === undefined ? null : campaignNews(viewed),
		community: community.fact
			? communityNews(community.fact, community.at)
			: null,
		daily: hub ? dailyNews(hub) : null,
		mine: mine.fact ? mineNews(mine.fact) : null,
		team: team ? teamNews(team) : null,
		workshop: workshop.fact ? workshopNews(workshop.fact) : null,
	};
}

/** On every contracts page: he stays while the page under him changes. */
export function HandlerLive() {
	const topic = handlerTopic(usePathname());
	const news = useHandlerNews();
	return (
		<MerchantScene
			compact
			merchant={HANDLER}
			news={topic ? news[topic] : null}
			topic={topic ?? undefined}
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
