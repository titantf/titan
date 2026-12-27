"use client";

import type {
	ConsoleFilter,
	ConsoleServer,
	ConsoleServerList,
} from "@hype/contracts/server-console";
import { CONSOLE_SERVERS_MAX } from "@hype/contracts/server-console";
import { TerminalIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { FilterBar } from "@/components/admin/kit/controls";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel, StaffPage } from "@/components/admin/kit/surface";
import {
	IN_PLACE,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { Flag } from "@/components/core/flag";
import { RelativeTime } from "@/components/site/relative-time";

import { BackToServers } from "../one-server/back-to-servers";
import { ServerTabs } from "../one-server/server-tabs";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { CommandBox } from "./command-box";
import { useConsoleFeed, useConsoleServers } from "./console-queries";
import { ConsoleSearch, KindToggles, kindsOf } from "./feed-filters";
import { FeedView, type Hold } from "./feed-view";
import { MessagePanel } from "./message-panel";
import { ModAccess } from "./mod-access";
import { ServerPicker } from "./server-picker";
import { WebhookButton } from "./webhook-dialog";

/** `with`: the other servers in the feed, by number. */
const DEFAULTS = { kinds: "", q: "", with: "" };
/** The feed of a server sends a sign of life every 15 seconds. */
const SILENT_MS = 60_000;

/** Servers whose console does not arrive, and since when. */
function SilentServers({
	now,
	seenAt,
	servers,
}: {
	now: number;
	seenAt: Readonly<Record<string, string | null>>;
	servers: readonly ConsoleServer[];
}) {
	const silent = servers.flatMap((server) => {
		const seen = seenAt[server.id];
		// Not asked for yet.
		if (seen === undefined) {
			return [];
		}
		return seen === null || now - Date.parse(seen) > SILENT_MS
			? [{ seen, server }]
			: [];
	});
	return silent.map(({ seen, server }) => (
		<p className="text-sm text-warning" key={server.id}>
			{seen === null ? (
				`${server.name} has never sent its console: the console feed is not set up on its machine.`
			) : (
				<>
					{server.name} sends no console now. Last heard{" "}
					<RelativeTime date={seen} />.
				</>
			)}
		</p>
	));
}

function ConsoleFeed({
	filter,
	servers,
}: {
	filter: ConsoleFilter;
	servers: readonly ConsoleServer[];
}) {
	const ids = servers.map((server) => server.id);
	const { data, dataUpdatedAt, error, refetch } = useConsoleFeed(ids);
	const [hold, setHold] = useState<Hold | null>(null);
	const names = useMemo(
		() =>
			servers.length > 1
				? new Map(servers.map((server) => [server.id, server.name]))
				: null,
		[servers]
	);
	if (!data) {
		return error ? (
			<LoadError
				error={error}
				onRetry={() => refetch()}
				title="Could not read the console"
			/>
		) : (
			<SkeletonRows className="h-[50dvh] rounded-lg" count={1} />
		);
	}
	return (
		<>
			{error ? (
				<p className="text-sm text-warning" role="status">
					New lines do not arrive at the moment. Trying again.
				</p>
			) : (
				<SilentServers
					now={dataUpdatedAt}
					seenAt={data.seenAt}
					servers={servers}
				/>
			)}
			<FeedView
				feed={data}
				filter={filter}
				hold={hold}
				// Older lines are read for one filter.
				key={`${filter.kinds.join(",")}|${filter.q}`}
				names={names}
				onHold={setHold}
				serverIds={ids}
			/>
		</>
	);
}

function ConsoleBody({
	canRoot,
	list: { access, servers },
	main,
}: {
	canRoot: boolean;
	list: ConsoleServerList;
	main: ConsoleServer;
}) {
	const [filters, setFilters] = useUrlFilters(DEFAULTS, IN_PLACE);
	const filter = useMemo(
		() => ({ kinds: kindsOf(filters.kinds), q: filters.q }),
		[filters.kinds, filters.q]
	);
	const shown = useMemo(() => {
		const labels = new Set(filters.with.split(","));
		const others = servers.filter(
			(server) => server.id !== main.id && labels.has(server.label)
		);
		return [main, ...others].slice(0, CONSOLE_SERVERS_MAX);
	}, [filters.with, main, servers]);
	return (
		<StaffPage
			actions={
				<>
					<BackToServers />
					{main.webhook ? (
						<WebhookButton server={main} webhook={main.webhook} />
					) : null}
				</>
			}
			badge={
				<StatusPill dot tone={main.online ? "good" : "neutral"}>
					{main.online ? "Online" : "Offline"}
				</StatusPill>
			}
			description={main.map ? `${main.address}, on ${main.map}` : main.address}
			title={
				<span className="wrap-anywhere inline-flex items-center gap-2">
					<Flag className="h-4 w-6" code={main.countryId} />
					{main.name}
				</span>
			}
		>
			<ServerTabs id={main.id} />
			<Panel aria-label="Live console" className="space-y-3">
				<FilterBar>
					<ConsoleSearch onChange={(q) => setFilters({ q })} q={filters.q} />
					<ServerPicker
						main={main}
						onChange={(others) => setFilters({ with: others.join(",") })}
						others={shown.slice(1).map((server) => server.label)}
						servers={servers}
					/>
					<KindToggles
						kinds={filter.kinds}
						label="Lines to show"
						onChange={(kinds) => setFilters({ kinds: kinds.join(",") })}
					/>
				</FilterBar>
				<ConsoleFeed
					filter={filter}
					key={shown.map((server) => server.id).join(",")}
					servers={shown}
				/>
			</Panel>
			{access.commands === "none" ? null : (
				<>
					<CommandBox commands={access.commands} servers={shown} />
					<MessagePanel servers={servers} />
				</>
			)}
			{canRoot ? <ModAccess mods={access.mods} /> : null}
		</StaffPage>
	);
}

/** The live console of one server, or of several together (#1748). */
export function ConsolePage({
	canRoot,
	server,
}: {
	canRoot: boolean;
	/** Its number, as staff see it on the server list, or its id. */
	server: string;
}) {
	const { data, error, refetch } = useConsoleServers();
	const main = data?.servers.find(
		({ id, label }) => id === server || label === server
	);
	if (data && main) {
		return <ConsoleBody canRoot={canRoot} list={data} main={main} />;
	}
	let body = <SkeletonRows className="h-[50dvh] rounded-xl" count={1} />;
	if (data) {
		body = (
			<EmptyState
				hint="It is not on the server list, or you may not see it."
				icon={TerminalIcon}
				title="No server with this number"
			/>
		);
	} else if (error) {
		body = (
			<LoadError
				error={error}
				onRetry={() => refetch()}
				title="Could not open the console"
			/>
		);
	}
	return (
		<StaffPage actions={<BackToServers />} title="Live console">
			{body}
		</StaffPage>
	);
}
