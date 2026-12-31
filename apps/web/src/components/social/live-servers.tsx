import { Num } from "@/components/core/num";
import type { BrowserResponse, ServerView } from "@/components/servers/types";

/** Servers that answer right now, fullest first. */
export function liveServers(data: BrowserResponse | null): ServerView[] {
	return (data?.servers ?? [])
		.filter((server) => server.live && server.state)
		.sort((a, b) => (b.state?.players ?? 0) - (a.state?.players ?? 0));
}

/** Players and servers across every region (the "ALL" aggregate). */
export function liveTotals(data: BrowserResponse | null): {
	players: number;
	servers: number;
} {
	const all = data?.regions.find((region) => region.region === "ALL");
	return { players: all?.players ?? 0, servers: all?.servers ?? 0 };
}

/** The totals, or null while nobody knows them (the list did not load, or the
 *  status check stopped): a 0 would be made up. */
export const knownTotals = (data: BrowserResponse | null) =>
	data === null || data.statusKnown === false ? null : liveTotals(data);

/** What a live block says when it lists no server, and why. */
export function noLiveText(data: BrowserResponse | null): string {
	if (data === null) {
		return "The server list did not load. Open it to try again.";
	}
	return data.statusKnown === false
		? "Server status is not updating right now."
		: "No server is up right now.";
}

/** "12 playing now"; only a title while the number is not known. */
export function LiveTitle({ data }: { data: BrowserResponse | null }) {
	const totals = knownTotals(data);
	return totals ? (
		<>
			<LiveDot />
			<Num value={totals.players} /> playing now
		</>
	) : (
		"Game servers"
	);
}

export function LiveDot() {
	return (
		<span aria-hidden="true" className="relative flex size-2.5 shrink-0">
			<span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
			<span className="relative inline-flex size-2.5 rounded-full bg-success" />
		</span>
	);
}
