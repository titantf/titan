"use client";

import {
	HOST_KIND_LABELS,
	type ServerHost,
} from "@hype/contracts/staff-server-hosts";
import { useQuery } from "@tanstack/react-query";
import { ChevronRightIcon, ServerIcon } from "lucide-react";
import Link from "next/link";

import {
	ListTools,
	NoListMatch,
	useListTools,
} from "@/components/admin/kit/list-tools";
import type { ListFilter } from "@/components/admin/kit/list-tools-rows";
import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel, PanelTitle } from "@/components/admin/kit/surface";
import { countLabel } from "@/lib/format";

import { PLACE_SORTS, placeText } from "../server-list-tools";
import { ServerPlaceName } from "../server-place-name";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { hostHref } from "./host-links";
import { hostListQuery } from "./host-queries";

/** "Connected", "Read only" or "Not connected", with its colour. */
export function hostState(host: ServerHost): { label: string; tone: Tone } {
	if (host.problem) {
		return { label: "Not connected", tone: "neutral" };
	}
	return host.writes
		? { label: "Connected", tone: "good" }
		: { label: "Read only", tone: "wait" };
}

const FILTERS: readonly ListFilter<ServerHost>[] = [
	{ label: "Connected", match: (h) => !h.problem, value: "connected" },
	{
		label: "Read only",
		match: (h) => !(h.problem || h.writes),
		value: "read-only",
	},
	{ label: "Not connected", match: (h) => Boolean(h.problem), value: "off" },
];

const hostText = (host: ServerHost) =>
	placeText(
		host,
		hostState(host).label,
		host.kind ? HOST_KIND_LABELS[host.kind] : ""
	);

function HostRow({ host }: { host: ServerHost }) {
	const state = hostState(host);
	const via = host.kind ? HOST_KIND_LABELS[host.kind] : null;
	return (
		<li>
			<Link
				className="flex items-center gap-3 rounded-lg px-2 py-2.5 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
				href={hostHref(host.id)}
			>
				{/* On a phone the pill goes under the text, which needs the width. */}
				<div className="flex min-w-0 flex-1 gap-x-3 gap-y-2 max-md:flex-col md:items-center">
					<div className="min-w-0 md:flex-1">
						<ServerPlaceName className="text-sm" place={host} />
						<p className="mt-0.5 text-muted-foreground text-sm">
							{host.problem ?? `Through ${via}`}
						</p>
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

/** Every registered game server and whether its machine can be managed here. */
export function HostsView() {
	const hosts = useQuery(hostListQuery);
	const { data } = hosts;
	const { shown, tools } = useListTools({
		filters: FILTERS,
		rows: data?.items,
		sorts: PLACE_SORTS,
		textOf: hostText,
	});
	if (!data) {
		return hosts.error ? (
			<LoadError
				error={hosts.error}
				onRetry={() => hosts.refetch()}
				title="Could not load the servers"
			/>
		) : (
			<SkeletonRows className="h-14 rounded-xl" count={4} />
		);
	}
	if (data.items.length === 0) {
		return (
			<EmptyState
				hint="Add a game server under Game servers first."
				icon={ServerIcon}
				title="No game servers are registered"
			/>
		);
	}
	const connected = data.items.filter((host) => !host.problem).length;
	return (
		<Panel aria-label="Servers">
			<PanelTitle
				hint={
					connected > 0
						? `${countLabel(connected, "server")} connected.`
						: "None are connected yet. A server is connected once the Titan server has its panel's address and key."
				}
				title={countLabel(data.items.length, "server")}
			/>
			<div className="mt-3">
				<ListTools
					label="Search servers"
					placeholder="Name, address or country"
					tools={tools}
				/>
			</div>
			{shown.length === 0 ? <NoListMatch noun="servers" tools={tools} /> : null}
			<ul className="mt-2">
				{shown.map((host) => (
					<HostRow host={host} key={host.id} />
				))}
			</ul>
		</Panel>
	);
}
