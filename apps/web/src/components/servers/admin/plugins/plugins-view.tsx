"use client";

import type { PluginServerSummary } from "@hype/contracts/staff-server-plugins";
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
import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel, PanelTitle } from "@/components/admin/kit/surface";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { PLACE_SORTS, placeText } from "../server-list-tools";
import { ServerPlaceName } from "../server-place-name";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { pluginServersQuery, pluginsHref } from "./plugin-queries";

/** The pill of a server: failed plugins first, then changes not applied yet. */
export function serverPluginState(server: PluginServerSummary): {
	label: string;
	tone: Tone;
} {
	if (!server.reportedAt) {
		return { label: "No report yet", tone: "neutral" };
	}
	if (server.counts.failed > 0) {
		return { label: `${server.counts.failed} failed`, tone: "bad" };
	}
	if (server.pending > 0) {
		return { label: `${server.pending} waiting`, tone: "wait" };
	}
	return { label: "All loaded", tone: "good" };
}

const FILTERS: readonly ListFilter<PluginServerSummary>[] = [
	{ label: "Failed", match: (s) => s.counts.failed > 0, value: "failed" },
	{ label: "Waiting", match: (s) => s.pending > 0, value: "waiting" },
	{ label: "No report yet", match: (s) => !s.reportedAt, value: "silent" },
];

const SORTS: readonly ListSort<PluginServerSummary>[] = [
	...PLACE_SORTS,
	{
		compare: (a, b) => b.counts.failed - a.counts.failed,
		label: "Most failed",
		value: "failed",
	},
	{
		compare: (a, b) => byNewest(a.reportedAt, b.reportedAt),
		label: "Reported last",
		value: "reported",
	},
];

const serverText = (server: PluginServerSummary) =>
	placeText(server, server.template?.name ?? "");

function countsLine(server: PluginServerSummary): string {
	const { counts } = server;
	const parts = [`${counts.running} running`];
	if (counts.failed > 0) {
		parts.push(`${counts.failed} failed`);
	}
	if (server.offCount > 0) {
		parts.push(`${server.offCount} off`);
	}
	return parts.join(", ");
}

function ServerRow({ server }: { server: PluginServerSummary }) {
	const state = serverPluginState(server);
	return (
		<li>
			<Link
				className="flex items-center gap-3 rounded-lg px-2 py-2.5 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
				href={pluginsHref(server.id)}
			>
				{/* On a phone the pill goes under the text, which needs the width. */}
				<div className="flex min-w-0 flex-1 gap-x-3 gap-y-2 max-md:flex-col md:items-center">
					<div className="min-w-0 md:flex-1">
						<ServerPlaceName
							className="text-sm"
							note={server.enabled ? null : "disabled"}
							place={server}
						/>
						<p className="mt-0.5 text-muted-foreground text-sm">
							{server.reportedAt ? (
								<>
									{countsLine(server)} · reported{" "}
									<RelativeTime date={server.reportedAt} />
								</>
							) : (
								"Has not reported its plugins yet"
							)}
						</p>
						{server.template ? (
							<p className="text-muted-foreground text-sm">
								From template {server.template.name}
							</p>
						) : null}
					</div>
					<StatusPill dot tone={state.tone}>
						{state.label}
					</StatusPill>
				</div>
				<ChevronRightIcon
					aria-hidden
					className="size-4 shrink-0 text-muted-foreground"
				/>
			</Link>
		</li>
	);
}

/** Every game server with what its last plugin report said. */
export function PluginsView() {
	const servers = useQuery(pluginServersQuery);
	const { data } = servers;
	const { shown, tools } = useListTools({
		filters: FILTERS,
		rows: data?.items,
		sorts: SORTS,
		textOf: serverText,
	});
	if (!data) {
		return servers.error ? (
			<LoadError
				error={servers.error}
				onRetry={() => servers.refetch()}
				title="Could not load the servers"
			/>
		) : (
			<SkeletonRows className="h-14 rounded-xl" count={4} />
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
				hint="Add a game server first; its plugins show here after its next map start."
				icon={ServerIcon}
				title="No game servers are registered"
			/>
		);
	}
	const reported = data.items.filter((server) => server.reportedAt).length;
	return (
		<Panel aria-label="Servers">
			<PanelTitle
				hint={
					reported > 0
						? `${countLabel(reported, "server")} reported their plugins. Changes apply at each server's next map change.`
						: "None has reported its plugins yet. A server sends the list at every map start."
				}
				title={countLabel(data.items.length, "server")}
			/>
			<div className="mt-3">
				<ListTools
					label="Search servers"
					placeholder="Name, address or template"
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
