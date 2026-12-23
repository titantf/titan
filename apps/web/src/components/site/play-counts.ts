import type { ServersNow } from "@hype/contracts/servers";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { formatNumber, formatNumberFull } from "@/lib/format";
import { livePoll } from "@/lib/query-policy";

/** "950", "1.2K", "12.3K": cut, never rounded up. */
export const shortCount = (value: number): string =>
	value >= 1000 && value < 10_000
		? `${Math.trunc(value / 100) / 10}K`
		: formatNumber(value);

/**
 * "(12 online, 5 playing)", "(12 online)" with nobody playing or when the
 * servers' state is unknown. Null when there is nothing to tell, so the
 * button never shows a made-up 0.
 */
export function playCounts(
	now: ServersNow | undefined,
	write: (value: number) => string = shortCount
): string | null {
	if (!now || now.online <= 0) {
		return null;
	}
	const playing = now.playing ? `, ${write(now.playing)} playing` : "";
	return `(${write(now.online)} online${playing})`;
}

/**
 * The counts for the Play button: `short` is drawn beside "Play", `full` has
 * the exact numbers for the tooltip and the screen reader label. Both null
 * until they are read, or when they can't be.
 */
export function usePlayCounts(): { full: string | null; short: string | null } {
	const { data } = useQuery({
		queryFn: () => api.get<ServersNow>("/api/servers/now"),
		queryKey: ["servers", "now"],
		refetchInterval: livePoll(30_000),
		staleTime: 15_000,
	});
	return { full: playCounts(data, formatNumberFull), short: playCounts(data) };
}
