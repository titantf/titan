"use client";

import { linkTargetProps } from "@hype/contracts/own-site";
import { Button } from "@hype/ui/components/button";
import { DownloadIcon, ExternalLinkIcon, PlugIcon } from "lucide-react";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { playersNowLabel } from "../shared/format";

const WORKSHOP_ID = /^\d{1,20}$/;

/**
 * The row under the hero: Join the best server running the map, who is on
 * it now, when it was added and the .bsp download.
 */
export function MapActions({
	join,
	playersNow,
	serversNow,
	addedAt,
	downloadUrl,
	workshopId,
}: {
	join: { href: string; label: string } | null;
	playersNow: number;
	serversNow: number;
	addedAt: string | null;
	downloadUrl: string | null;
	workshopId: string | null;
}) {
	const workshop =
		workshopId && WORKSHOP_ID.test(workshopId)
			? `https://steamcommunity.com/sharedfiles/filedetails/?id=${workshopId}`
			: null;
	return (
		<div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-card p-3 sm:px-4">
			{join ? (
				<Button
					aria-label={`Join ${join.label}`}
					className="h-10 bg-brand px-4 text-base text-brand-foreground hover:bg-brand/85"
					nativeButton={false}
					onClick={() =>
						toast.success("Joining..", {
							description: "You are now on the way to the server.",
						})
					}
					render={<a href={join.href} />}
				>
					<PlugIcon />
					Join
				</Button>
			) : null}
			<div className="min-w-0 flex-1 basis-56 text-sm">
				<p className="font-medium">
					{playersNowLabel(playersNow)}
					{serversNow > 0 ? (
						<span className="font-normal text-muted-foreground">
							{" "}
							on {countLabel(serversNow, "server")}
						</span>
					) : null}
				</p>
				{join ? (
					<p className="truncate text-muted-foreground text-xs">{join.label}</p>
				) : (
					<p className="text-muted-foreground text-xs">
						No server is running this map right now.
					</p>
				)}
			</div>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
				{addedAt ? (
					<RelativeTime
						className="text-muted-foreground text-xs"
						date={addedAt}
						prefix="Added"
						withTitle
					/>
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
						render={<a href={downloadUrl} {...linkTargetProps(downloadUrl)} />}
						size="sm"
						variant="outline"
					>
						<DownloadIcon />
						Download .bsp.bz2
					</Button>
				) : null}
			</div>
		</div>
	);
}
