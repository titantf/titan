"use client";

import { Badge } from "@hype/ui/components/badge";

import { RelativeTime } from "@/components/site/relative-time";

type Source = "a2s" | "plugin" | null;

/** Staff view of a server's live state (API `live`, services/servers/live-state/admin.ts). */
export interface LiveStatus {
	a2sError: string;
	lastA2sAt: string | null;
	lastPluginAt: string | null;
	lastPluginEvent: string;
	lastSnapshotAt: string | null;
	misses: number;
	online: boolean;
	polled: boolean;
	revision: number;
	rttMs: number | null;
	since: string | null;
	sources: { counts: Source; info: Source; list: Source; round: Source };
}

const SOURCE_LABEL: Record<"a2s" | "plugin", string> = {
	a2s: "A2S",
	plugin: "plugin",
};

/** "A2S" / "plugin" / "A2S + plugin" from the parts' last writers. */
function sourceText(sources: LiveStatus["sources"]): string {
	const used = new Set(
		[sources.info, sources.counts, sources.list, sources.round].filter(
			(s): s is "a2s" | "plugin" => s !== null
		)
	);
	if (used.size === 0) {
		return "none yet";
	}
	return [...used].map((s) => SOURCE_LABEL[s]).join(" + ");
}

function When({ at, never }: { at: string | null; never: string }) {
	return at ? <RelativeTime date={at} withTitle /> : <span>{never}</span>;
}

/** Status column of the admin servers registry. */
export function LiveStatusCell({ live }: { live: LiveStatus | null }) {
	if (!live) {
		return (
			<span className="text-muted-foreground text-xs">
				No A2S answer or plugin data yet
			</span>
		);
	}
	return (
		<div className="space-y-1 text-xs" data-shot="live-status">
			<div className="flex flex-wrap items-center gap-1.5">
				<Badge variant={live.online ? "secondary" : "destructive"}>
					{live.online ? "Online" : "Offline"}
				</Badge>
				{live.since ? (
					<span className="text-muted-foreground">
						since <RelativeTime date={live.since} withTitle />
					</span>
				) : null}
			</div>
			<div className="text-muted-foreground">
				A2S: <When at={live.lastA2sAt} never="never answered" />
				{live.rttMs === null ? null : <> · {live.rttMs} ms</>}
				{live.a2sError ? (
					<>
						{" "}
						· {live.misses} missed ({live.a2sError})
					</>
				) : null}
				{live.polled ? null : <> · poller not running</>}
			</div>
			<div className="text-muted-foreground">
				Plugin: <When at={live.lastPluginAt} never="no events" />
				{live.lastPluginEvent ? <> · {live.lastPluginEvent}</> : null}
			</div>
			<div className="text-muted-foreground">
				Source: {sourceText(live.sources)}
			</div>
		</div>
	);
}
