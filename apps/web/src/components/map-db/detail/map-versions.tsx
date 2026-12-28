import type { MapDetail, MapVersion } from "@hype/contracts/maps";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import { HistoryIcon } from "lucide-react";
import Link from "next/link";

import { mapHref } from "../list/map-card";
import { formatHours, NO_PLAY_YET } from "../shared/format";
import { RatingLine } from "../shared/stars";
import { Panel } from "./panel";

const STATE_LABEL: Record<MapVersion["state"], string> = {
	current: "Current",
	newer: "Newer",
	old: "Old version",
};

/** On the page of an old version: that it is one, and the link to the current. */
export function OldVersionNotice({
	detail,
}: {
	detail: Pick<MapDetail, "name" | "versions">;
}) {
	const { versions = [] } = detail;
	const own = versions.find(({ name }) => name === detail.name);
	const current = versions.find(({ state }) => state === "current");
	if (own?.state !== "old" || !current) {
		return null;
	}
	return (
		<p className="flex items-start gap-2.5 rounded-xl bg-card px-4 py-3 text-sm sm:px-5">
			<HistoryIcon
				aria-hidden="true"
				className="mt-0.5 size-4 shrink-0 text-muted-foreground"
			/>
			<span className="min-w-0">
				This is an old version.{" "}
				{current.rotationServers > 0
					? "Our servers play "
					: "The newest version is "}
				<Link
					className="break-words font-semibold underline underline-offset-4"
					href={mapHref(current.name)}
				>
					{current.name}
				</Link>
				.
			</span>
		</p>
	);
}

/** Every version of the map with its own rating and play time, current first. */
export function MapVersions({
	detail,
}: {
	detail: Pick<MapDetail, "name" | "versions">;
}) {
	const { versions = [] } = detail;
	if (versions.length < 2) {
		return null;
	}
	return (
		<Panel id="map-versions" title="Versions">
			<ul className="space-y-1.5">
				{versions.map((version) => (
					<VersionRow
						here={version.name === detail.name}
						key={version.name}
						version={version}
					/>
				))}
			</ul>
		</Panel>
	);
}

function VersionRow({ here, version }: { here: boolean; version: MapVersion }) {
	const played =
		version.secondsPlayed > 0
			? `${formatHours(version.secondsPlayed)} played`
			: NO_PLAY_YET;
	return (
		<li>
			<Link
				aria-current={here ? "page" : undefined}
				className={cn(
					"flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-muted/50 px-3 py-2.5 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring sm:px-4",
					here && "bg-tint-strong"
				)}
				href={mapHref(version.name)}
			>
				<span className="flex min-w-0 grow basis-60 flex-wrap items-center gap-2">
					<span className="min-w-0 break-all font-semibold text-sm">
						{version.name}
					</span>
					<Badge
						variant={version.state === "current" ? "default" : "secondary"}
					>
						{STATE_LABEL[version.state]}
					</Badge>
				</span>
				<RatingLine className="sm:w-32" rating={version.rating} />
				<span className="text-muted-foreground text-xs tabular-nums sm:w-32 sm:text-right">
					{played}
				</span>
			</Link>
		</li>
	);
}
