"use client";

import { serverPlaceCode } from "@hype/game-contract/server-places";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { ServerIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Flag } from "@/components/core/flag";
import { Num } from "@/components/core/num";
import { OpenSection } from "@/components/core/open-section";
import { announceJoin } from "@/components/servers/announce-join";
import { BoostMark } from "@/components/servers/boosts/boost-badge";
import { coverOf } from "@/components/servers/modes";
import type { BrowserResponse, ServerView } from "@/components/servers/types";
import {
	knownTotals,
	LiveDot,
	liveServers,
	noLiveText,
} from "@/components/social/live-servers";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { mapSrc } from "@/lib/art-src";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";
import { serverBrowserKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import {
	WidgetButton,
	WidgetCard,
	WidgetEmpty,
	WidgetLink,
	WidgetLoading,
	WidgetThumb,
} from "../widget-card";
import { useWidgetSeed } from "../widget-seed";

/** How many regions the widget lists, busiest first. */
const MAX_REGIONS = 4;

/**
 * The fullest live server of each region, busiest region first (the Play
 * page's own list, GET /api/servers). A region with nobody on still shows its
 * fullest server, after the busy ones.
 */
export function busiestByRegion(
	data: BrowserResponse | null,
	limit = MAX_REGIONS
): ServerView[] {
	const best = new Map<string, ServerView>();
	for (const server of liveServers(data)) {
		const region = server.region || "-";
		if (!best.has(region)) {
			best.set(region, server);
		}
	}
	return [...best.values()].slice(0, limit);
}

function ServerLine({ server }: { server: ServerView }) {
	const t = useT();
	const players = server.state?.players ?? 0;
	const slots = server.state?.slots ?? 0;
	const name = server.state?.hostname || server.address;
	return (
		<li className="flex items-center gap-3 py-2">
			<WidgetThumb shape="wide" src={mapSrc(coverOf(server), 256)} />
			<span className="min-w-0 flex-1">
				<span className="flex min-w-0 items-center gap-1.5">
					<span className="truncate font-semibold text-sm">{name}</span>
					{server.boost ? <BoostMark boost={server.boost} /> : null}
				</span>
				<span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
					<Flag className="shrink-0" code={server.flagId || server.countryId} />
					<span className="truncate">
						{serverPlaceCode(server) || "-"} ·{" "}
						<b
							className={cn(
								"font-mono font-semibold",
								players > 0 && "text-foreground"
							)}
						>
							{players}/{slots}
						</b>{" "}
						· {server.state?.mapName || server.state?.map || t("Loading map")}
					</span>
				</span>
			</span>
			<WidgetButton
				external
				href={server.connectUrl}
				label={t("Join {name}", { name })}
				onClick={announceJoin}
			>
				{t("Join")}
			</WidgetButton>
		</li>
	);
}

/**
 * Servers now: players online across every region, then the busiest server
 * of each region with one-click Join (steam://connect, as on the Play page).
 * Starts from the list the page read on the server and refreshes with the
 * Play page's own query (same key, same poll). Hidden with the server list
 * (the `servers` switch, OpenSection).
 */
export function ServersWidget() {
	const t = useT();
	const seed = useWidgetSeed();
	const { data = null, isError } = useQuery({
		initialData: seed.servers ?? undefined,
		queryFn: () => api.get<BrowserResponse>("/api/servers"),
		queryKey: serverBrowserKey(""),
		refetchInterval: livePoll(15_000),
		refetchIntervalInBackground: false,
		retry: false,
	});
	const rows = busiestByRegion(data);
	const totals = knownTotals(data);
	let body: ReactNode;
	if (rows.length > 0) {
		body = (
			<ul className="divide-y divide-foreground/5">
				{rows.map((server) => (
					<ServerLine key={server.id} server={server} />
				))}
			</ul>
		);
	} else if (data || isError) {
		body = <WidgetEmpty icon={ServerIcon}>{t(noLiveText(data))}</WidgetEmpty>;
	} else {
		body = <WidgetLoading rows={3} />;
	}
	return (
		<OpenSection href="/servers">
			<WidgetCard
				action={<WidgetLink href="/servers">{t("All servers")}</WidgetLink>}
				title={t(HOME_WIDGET_TITLES.servers)}
			>
				{totals ? (
					<p className="mb-2 flex items-center gap-2 text-sm">
						<LiveDot />
						<span>
							<b>
								<Num value={totals.players} />
							</b>{" "}
							playing now on <Num value={totals.servers} />{" "}
							{totals.servers === 1 ? "server" : "servers"}
						</span>
					</p>
				) : null}
				{body}
			</WidgetCard>
		</OpenSection>
	);
}
