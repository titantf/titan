"use client";

import { linkTargetProps } from "@hype/contracts/own-site";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	DownloadIcon,
	ExternalLinkIcon,
	PlugIcon,
	TimerIcon,
} from "lucide-react";
import Link from "next/link";
import { DownloadStatus, fileClick } from "@/components/core/file-download";
import { announceJoin } from "@/components/servers/announce-join";
import type { ServerView } from "@/components/servers/types";
import { serverName } from "@/components/servers/utils";
import { RelativeTime } from "@/components/site/relative-time";
import { missionMapHref } from "@/components/stats/mission-path";
import { countLabel } from "@/lib/format";

import { playersNowLabel } from "../shared/format";
import { useMapServers } from "./use-map-servers";
import { pickJoinServer } from "./view-model";

const WORKSHOP_ID = /^\d{1,20}$/;

/** Why there is no Join: the servers on this map now, null when unknown. */
function noJoinText(servers: ServerView[] | null): string {
	if (!servers) {
		return "We cannot tell which servers run this map right now. Try again in a moment.";
	}
	return servers.length > 0
		? "Full right now."
		: "No server is running this map right now.";
}

const playersOn = (servers: ServerView[]): number =>
	servers.reduce((sum, { state }) => sum + (state?.players ?? 0), 0);

/**
 * The row under the hero: Join the best server running the map, who is on
 * it now, when it was added, its MvM records and the .bsp download. Join and
 * the count follow the server list, or Join leads to another map after a while.
 */
export function MapActions({
	map,
	servers,
	playersNow,
	serversNow,
	addedAt,
	downloadUrl,
	missionsMap,
	workshopId,
}: {
	/** The map's file name. */
	map: string;
	/** The servers on it when the page was made; null: the list was silent. */
	servers: ServerView[] | null;
	/** The map record's own counts, for a page without its servers. */
	playersNow: number;
	serversNow: number;
	addedAt: string | null;
	downloadUrl: string | null;
	/** The map whose best mission times it links; null without missions. */
	missionsMap: string | null;
	workshopId: string | null;
}) {
	const live = useMapServers(servers, map);
	const join = pickJoinServer(live ?? []);
	const label = join ? serverName(join) : "";
	// The servers themselves know better than the record's counts.
	const counted = live?.length || servers?.length ? live : null;
	const players = counted ? playersOn(counted) : playersNow;
	const running = counted ? counted.length : serversNow;
	// Nobody knows who plays: "No one" would be a guess (#5412).
	const unknown = live === null && players === 0;
	const workshop =
		workshopId && WORKSHOP_ID.test(workshopId)
			? `https://steamcommunity.com/sharedfiles/filedetails/?id=${workshopId}`
			: null;
	return (
		<div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-card p-3 sm:px-4">
			{join ? (
				<Button
					aria-label={`Join ${label}`}
					className="h-10 bg-brand px-4 text-base text-brand-foreground hover:bg-brand/85"
					nativeButton={false}
					onClick={announceJoin}
					render={<a href={join.connectUrl} />}
				>
					<PlugIcon />
					Join
				</Button>
			) : null}
			<div className="min-w-0 flex-1 basis-56 text-sm">
				{unknown ? null : (
					<p className="font-medium">
						{playersNowLabel(players)}
						{running > 0 ? (
							<span className="font-normal text-muted-foreground">
								{" "}
								on {countLabel(running, "server")}
							</span>
						) : null}
					</p>
				)}
				<p className={cn("text-muted-foreground text-xs", join && "truncate")}>
					{join ? label : noJoinText(live)}
				</p>
			</div>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
				{addedAt ? (
					<RelativeTime
						className="text-muted-foreground text-xs max-sm:basis-full"
						date={addedAt}
						prefix="Added"
						withTitle
					/>
				) : null}
				{missionsMap ? (
					<Button
						nativeButton={false}
						render={<Link href={missionMapHref(missionsMap)} />}
						size="sm"
						variant="outline"
					>
						<TimerIcon />
						MvM records
					</Button>
				) : null}
				{workshop ? (
					<Button
						nativeButton={false}
						render={
							<a href={workshop} rel="noopener noreferrer" target="_blank" />
						}
						size="sm"
						variant="outline"
					>
						<ExternalLinkIcon />
						Workshop
					</Button>
				) : null}
				{downloadUrl ? (
					<Button
						nativeButton={false}
						onClick={fileClick({ href: downloadUrl })}
						render={<a href={downloadUrl} {...linkTargetProps(downloadUrl)} />}
						size="sm"
						variant="outline"
					>
						<DownloadIcon />
						Download .bsp.bz2
					</Button>
				) : null}
			</div>
			{downloadUrl ? <DownloadStatus file={{ href: downloadUrl }} /> : null}
		</div>
	);
}
