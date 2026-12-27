import { gradeInfo, gradePing } from "@hype/site/lib/ping/grade";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { pollEvery, useActivity } from "./activity";
import { keys } from "./keys";
import { useServers } from "./queries";
import { call } from "./tauri";

/** `ping_servers` (src-tauri/src/ping.rs): `ms` is null when no try was answered. */
export interface ServerPing {
	address: string;
	ms: number | null;
}

/** A server's ping as the UI shows it: undefined while the first one runs. */
export type PingValue = number | null | undefined;

const PING_EVERY = 30_000;

/**
 * Real A2S ping from this PC to each live server (#942), again every 30 s
 * while the window shows. One query for the whole app, so the home card and
 * the titan.tf pages in the window (Servers is the site's Play page, #944)
 * share one measurement. None while the player is in the game and the
 * launcher is out of focus (#1101): no packets beside the game's own.
 */
export function useServerPings(): ReadonlyMap<string, number | null> {
	const servers = useServers();
	const refetchInterval = pollEvery(useActivity(), PING_EVERY, false);
	const addresses = useMemo(
		() =>
			[
				...new Set(
					(servers.data ?? []).filter((s) => s.live).map((s) => s.address)
				),
			].sort(),
		[servers.data]
	);
	const pings = useQuery({
		enabled: addresses.length > 0,
		placeholderData: keepPreviousData,
		queryFn: () => call("ping_servers", { addresses }),
		queryKey: [...keys.pings, addresses],
		refetchInterval,
		staleTime: PING_EVERY,
	});
	return useMemo(
		() => new Map((pings.data ?? []).map((p) => [p.address, p.ms])),
		[pings.data]
	);
}

/** The website's grades and bars (packages/site/src/lib/ping/grade.ts), not a copy. */
export function pingLook(ms: number) {
	const info = gradeInfo(gradePing(ms));
	return { bars: info.bars, label: info.label, note: info.note };
}
