"use client";

import {
	type ServerThemeState,
	THEME_AUTO,
	THEME_NONE,
} from "@hype/contracts/staff-server-themes";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, ServerIcon } from "lucide-react";
import Link from "next/link";

import {
	ListTools,
	NoListMatch,
	useListTools,
} from "@/components/admin/kit/list-tools";
import {
	byNewest,
	type ListFilter,
	type ListSort,
} from "@/components/admin/kit/list-tools-rows";
import { EmptyState, Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { PLACE_SORTS, placeText } from "../server-list-tools";
import { ServerPlaceName } from "../server-place-name";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { themeWhy } from "./theme-model";
import { ThemePicture } from "./theme-picture";
import {
	themeServersQuery,
	themesHref,
	useThemeEverywhere,
	useThemePresets,
} from "./theme-queries";

const hasTheme = (server: ServerThemeState) =>
	server.reportedAt !== null && server.theme !== THEME_NONE;

const FILTERS: readonly ListFilter<ServerThemeState>[] = [
	{ label: "With a theme", match: hasTheme, value: "themed" },
	{ label: "No report yet", match: (s) => !s.reportedAt, value: "silent" },
];

const SORTS: readonly ListSort<ServerThemeState>[] = [
	...PLACE_SORTS,
	{
		compare: (a, b) => byNewest(a.reportedAt, b.reportedAt),
		label: "Reported last",
		value: "reported",
	},
];

function ServerRow({ server }: { server: ServerThemeState }) {
	const { titleOf } = useThemePresets();
	return (
		<li>
			<Link
				className="flex items-center gap-3 rounded-lg px-2 py-2.5 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
				href={themesHref(server.id)}
			>
				{server.reportedAt ? (
					<ThemePicture className="w-20 sm:w-24" name={server.theme} />
				) : null}
				<div className="min-w-0 flex-1">
					<ServerPlaceName
						className="text-sm"
						note={server.enabled ? null : "disabled"}
						place={server}
					/>
					{server.reportedAt ? (
						<>
							<p className="mt-0.5 break-words text-sm">
								{titleOf(server.theme)} on {server.map}
							</p>
							<p className="text-muted-foreground text-sm">
								{themeWhy(server)} · reported{" "}
								<RelativeTime date={server.reportedAt} />
							</p>
						</>
					) : (
						<p className="mt-0.5 text-muted-foreground text-sm">
							Has not reported its theme yet
						</p>
					)}
				</div>
				<ChevronRightIcon
					aria-hidden
					className="size-4 shrink-0 text-muted-foreground"
				/>
			</Link>
		</li>
	);
}

/** Takes back what "Every server" chose. */
function TakeBackButton() {
	const everywhere = useThemeEverywhere();
	return (
		<ConfirmButton
			busy={everywhere.isPending}
			confirmLabel="Take back"
			description="Every server forgets the theme saved for every map, and the ones saved for single maps. A theme that is on until the map ends stays on."
			onConfirm={() => everywhere.mutate(THEME_AUTO)}
			title="Take back the saved themes on every server?"
		>
			Take back everywhere
		</ConfirmButton>
	);
}

/** Every game server with the theme its map has now, and why. */
export function ThemesView({ canAdmin }: { canAdmin: boolean }) {
	const { titleOf } = useThemePresets();
	const servers = useQuery(themeServersQuery);
	const { data } = servers;
	const { shown, tools } = useListTools({
		filters: FILTERS,
		rows: data?.items,
		sorts: SORTS,
		textOf: (server) => placeText(server, server.map, titleOf(server.theme)),
	});
	if (!data) {
		return servers.error ? (
			<LoadError
				error={servers.error}
				onRetry={() => servers.refetch()}
				title="Could not load the servers"
			/>
		) : (
			// As tall as the usual list, so the presets below stay put.
			<SkeletonRows className="h-28 rounded-xl" count={8} />
		);
	}
	if (data.items.length === 0) {
		return (
			<EmptyState
				action={
					<Button
						nativeButton={false}
						render={<Link href="/admin/servers" />}
						variant="outline"
					>
						Open game servers
					</Button>
				}
				hint="Add a game server first; its theme shows here after its next map start."
				icon={ServerIcon}
				title="No game servers are registered"
			/>
		);
	}
	const themed = data.items.filter(hasTheme).length;
	return (
		<Panel aria-label="Servers">
			<PanelTitle
				actions={
					canAdmin && data.items.some(({ every }) => every !== "") ? (
						<TakeBackButton />
					) : null
				}
				hint={
					themed > 0
						? `${countLabel(themed, "map")} with a theme. A server reports at every map start and after every change.`
						: "Every map has its own look. A server reports at every map start and after every change."
				}
				title={countLabel(data.items.length, "server")}
			/>
			<div className="mt-3">
				<ListTools
					label="Search servers"
					placeholder="Name, address or theme"
					tools={tools}
				/>
			</div>
			{shown.length === 0 ? <NoListMatch noun="servers" tools={tools} /> : null}
			<ul className="mt-2">
				{shown.map((server) => (
					<ServerRow key={server.id} server={server} />
				))}
			</ul>
		</Panel>
	);
}
