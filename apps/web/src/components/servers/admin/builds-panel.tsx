"use client";

import type { StaffServerPlace } from "@hype/contracts/staff-server-place";
import { Badge } from "@hype/ui/components/badge";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";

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
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

import { PLACE_SORTS, placeText } from "./server-list-tools";
import { ServerPlaceName } from "./server-place-name";

type BuildStatus =
	| "ahead"
	| "behind"
	| "current"
	| "unpublished"
	| "unreported";

interface ServerBuild extends StaffServerPlace {
	dev: boolean;
	enabled: boolean;
	gameVersion: string | null;
	id: string;
	label: string;
	lastSeenAt: string | null;
	online: boolean;
	pluginVersion: string | null;
	reportedAt: string | null;
	smVersion: string | null;
	status: BuildStatus;
}

interface ServerBuilds {
	published: {
		commit: string;
		required: boolean;
		updatedAt: string | null;
		version: string;
	} | null;
	servers: ServerBuild[];
}

/** A build named after its commit (apps/server services/servers/builds.ts). */
const COMMIT_BUILD_RE = /^[0-9a-f]{7,40}$/;
/** The public repo the game plugins are built from. */
const PLUGINS_REPO = "titantf/titan";

const STATUS: Record<
	BuildStatus,
	{
		label: string;
		variant: "default" | "destructive" | "outline" | "secondary";
	}
> = {
	ahead: { label: "Ahead", variant: "secondary" },
	behind: { label: "Behind", variant: "destructive" },
	current: { label: "Up to date", variant: "outline" },
	unpublished: { label: "Nothing to compare", variant: "outline" },
	unreported: { label: "Not reported", variant: "outline" },
};

const FILTERS: readonly ListFilter<ServerBuild>[] = [
	{ label: "Behind", match: (s) => s.status === "behind", value: "behind" },
	{
		label: "Up to date",
		match: (s) => s.status === "current",
		value: "current",
	},
	{
		label: "Not reported",
		match: (s) => s.status === "unreported",
		value: "unreported",
	},
	{ label: "Offline", match: (s) => !s.online, value: "offline" },
];

const SORTS: readonly ListSort<ServerBuild>[] = [
	...PLACE_SORTS,
	{
		compare: (a, b) => byNewest(a.lastSeenAt, b.lastSeenAt),
		label: "Seen last",
		value: "seen",
	},
	{
		compare: (a, b) => byNewest(a.reportedAt, b.reportedAt),
		label: "Reported last",
		value: "reported",
	},
];

const buildText = (server: ServerBuild) =>
	placeText(
		server,
		`#${server.label}`,
		server.pluginVersion ?? "",
		server.smVersion ?? "",
		STATUS[server.status].label
	);

/** Admin → Servers → Builds: the Titan build each game server reports. */
export function BuildsPanel() {
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<ServerBuilds>("/api/servers/admin/builds"),
		queryKey: ["servers", "admin", "builds"],
		refetchInterval: livePoll(60_000),
	});
	const { shown, tools } = useListTools({
		filters: FILTERS,
		rows: data?.servers,
		sorts: SORTS,
		textOf: buildText,
	});
	// What is loaded stays when a later refresh fails.
	if (error && !data) {
		return (
			<QueryError
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load the server builds"
			/>
		);
	}
	if (!data) {
		return <Skeleton className="h-40 w-full" />;
	}
	return (
		<div className="space-y-4">
			<PublishedLine published={data.published} />
			{data.servers.length === 0 ? (
				<Empty className="border">
					<EmptyHeader>
						<EmptyTitle>No game servers yet</EmptyTitle>
						<EmptyDescription>
							Servers show up here once they are added under Registry.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<>
					<ListTools
						label="Search servers"
						placeholder="Name, address, number or build"
						tools={tools}
					/>
					{shown.length === 0 ? (
						<NoListMatch noun="servers" tools={tools} />
					) : (
						<BuildsTable servers={shown} />
					)}
					<ul className="space-y-2 md:hidden">
						{shown.map((s) => (
							<BuildCard key={s.id} server={s} />
						))}
					</ul>
				</>
			)}
		</div>
	);
}

function PublishedLine({
	published,
}: {
	published: ServerBuilds["published"];
}) {
	if (!published) {
		return (
			<p className="text-muted-foreground text-sm">
				No version is set under Required version, so servers are not compared.
			</p>
		);
	}
	return (
		<p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
			<span className="text-muted-foreground">Published build</span>
			<span className="font-medium font-mono">{published.version}</span>
			{published.commit ? (
				<span className="font-mono text-muted-foreground text-xs">
					{published.commit}
				</span>
			) : null}
			{published.required ? <Badge variant="secondary">Required</Badge> : null}
		</p>
	);
}

function StatusBadge({ server }: { server: ServerBuild }) {
	const status = STATUS[server.status];
	return (
		<span className="flex flex-wrap gap-1">
			<Badge variant={status.variant}>{status.label}</Badge>
			{server.dev ? <Badge variant="outline">Dev build</Badge> : null}
		</span>
	);
}

function ServerName({ server }: { server: ServerBuild }) {
	return (
		<ServerPlaceName
			note={server.enabled ? null : "hidden"}
			place={server}
			prefix={`#${server.label}`}
		/>
	);
}

function LastSeen({ server }: { server: ServerBuild }) {
	if (!server.lastSeenAt) {
		return <span className="text-muted-foreground">Never</span>;
	}
	return (
		<span className="flex items-center gap-1.5">
			<span
				aria-hidden
				className={
					server.online
						? "size-2 rounded-full bg-emerald-500"
						: "size-2 rounded-full bg-muted-foreground/40"
				}
			/>
			<RelativeTime date={server.lastSeenAt} withTitle />
			<span className="sr-only">
				{server.online ? "(online)" : "(offline)"}
			</span>
		</span>
	);
}

function BuildText({ server }: { server: ServerBuild }) {
	if (!server.pluginVersion) {
		// No fake value: say it has not reported, and since when we know of it.
		return (
			<span className="flex flex-col text-muted-foreground">
				<span>Not reported yet</span>
				{server.lastSeenAt ? (
					<RelativeTime
						className="text-xs"
						date={server.lastSeenAt}
						prefix="Server last seen"
					/>
				) : (
					<span className="text-xs">Server never seen online</span>
				)}
			</span>
		);
	}
	const version = server.pluginVersion;
	return (
		<span className="flex flex-col">
			{COMMIT_BUILD_RE.test(version) ? (
				// Named after the commit the plugins were built from (game server
				// setup): open it in the public plugins repo.
				<a
					className="w-fit rounded-sm font-mono outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					href={`https://github.com/${PLUGINS_REPO}/commit/${version}`}
					rel="noopener"
					target="_blank"
					title={`Commit ${version} on GitHub`}
				>
					{version}
				</a>
			) : (
				<span className="font-mono">{version}</span>
			)}
			{server.reportedAt ? (
				<RelativeTime
					className="text-muted-foreground text-xs"
					date={server.reportedAt}
					prefix="Reported"
				/>
			) : null}
		</span>
	);
}

const NOT_REPORTED = "Not reported yet";

function BuildsTable({ servers }: { servers: ServerBuild[] }) {
	return (
		<div className="@container hidden md:block">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Server</TableHead>
						<TableHead>Titan build</TableHead>
						<TableHead>Status</TableHead>
						<TableHead className="hidden @3xl:table-cell">SourceMod</TableHead>
						<TableHead>Last seen</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{servers.map((s) => (
						<TableRow key={s.id}>
							<TableCell className="w-full min-w-0 max-w-0 @3xl:w-auto @3xl:max-w-72">
								<ServerName server={s} />
								<span className="block truncate text-muted-foreground text-xs @3xl:hidden">
									SourceMod {s.smVersion ?? "not reported yet"}
								</span>
							</TableCell>
							<TableCell className="text-sm">
								<BuildText server={s} />
							</TableCell>
							<TableCell>
								<StatusBadge server={s} />
							</TableCell>
							<TableCell className="hidden text-sm tabular-nums @3xl:table-cell">
								{s.smVersion ?? NOT_REPORTED}
							</TableCell>
							<TableCell className="text-sm">
								<LastSeen server={s} />
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}

function BuildCard({ server }: { server: ServerBuild }) {
	return (
		<li className="space-y-2 rounded-lg bg-tint p-3 text-sm">
			<ServerName server={server} />
			<StatusBadge server={server} />
			<dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
				<dt className="text-muted-foreground">Titan build</dt>
				<dd>
					<BuildText server={server} />
				</dd>
				<dt className="text-muted-foreground">SourceMod</dt>
				<dd className="tabular-nums">{server.smVersion ?? NOT_REPORTED}</dd>
				<dt className="text-muted-foreground">Last seen</dt>
				<dd>
					<LastSeen server={server} />
				</dd>
			</dl>
		</li>
	);
}
