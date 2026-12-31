"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, TerminalIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/admin/kit/surface";
import {
	IN_PLACE,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { ApiError, api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { ADMIN_RCON_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { PanelCard } from "./panel-card";
import { CommandInput } from "./rcon/command-input";
import { useRconConfirm } from "./rcon/use-rcon-confirm";

interface RconData {
	online: {
		address: string;
		countryId: string;
		hostname: string;
		id: string;
		label: string;
		map: string;
		region: string;
	}[];
	recent: {
		command: string;
		createdAt: string;
		id: number | string;
		issued: boolean;
		issuer: { name: string; steamId: string };
		response: string | null;
		server: { address: string; label: string } | null;
	}[];
}

/**
 * The chosen server is in the address, so a reload and Back keep it. As `host`
 * it is not remembered (filter-memory.ts): a new visit starts with no server,
 * so no command goes to the one of last week.
 */
const FILTERS = { host: "" };

/** A server in the menu, and in the closed box once chosen. */
const serverLine = (s: RconData["online"][number]) =>
	`${s.countryId} - ${s.hostname} - ${s.map} - ${s.address}`;

/** Legacy /admin/rcon: queue a console command for a live server. */
export function RconPanel() {
	const queryClient = useQueryClient();
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<RconData>("/api/servers/admin/rcon"),
		queryKey: ADMIN_RCON_KEY,
		refetchInterval: livePoll(10_000),
	});
	const [filters, setFilters] = useUrlFilters(FILTERS, IN_PLACE);
	// A server that went offline is not in the menu: none is chosen then.
	const chosen = data?.online.find((server) => server.id === filters.host);
	const serverId = chosen?.id ?? "";
	const [command, setCommand] = useState("");
	const run = useMutation({
		mutationFn: (line: string) =>
			api.post<{ message: string }>("/api/servers/admin/rcon", {
				command: line,
				serverId,
			}),
		onError: (e) =>
			toast.error(
				e instanceof ApiError ? e.message : "Could not queue command"
			),
		onSuccess: (res) => {
			toast.success(res.message);
			setCommand("");
			queryClient.invalidateQueries({ queryKey: ADMIN_RCON_KEY });
		},
	});

	const { ask, dialog } = useRconConfirm(
		run.mutate,
		chosen ? `${chosen.hostname} (${chosen.address})` : undefined
	);

	if (isPending) {
		return <Skeleton className="h-64 w-full" />;
	}
	// What is loaded stays when a later refresh fails.
	if (error && !data) {
		return (
			<QueryError
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load RCON status"
			/>
		);
	}
	return (
		<div className="space-y-4">
			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2 text-sm">
						<TerminalIcon className="size-4" /> Run a command
					</CardTitle>
				</CardHeader>
				<CardContent>
					<form
						className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,320px)_1fr_auto] md:items-end"
						onSubmit={(e) => {
							e.preventDefault();
							if (serverId && command.trim() && !run.isPending) {
								ask(command);
							}
						}}
					>
						<Field>
							<FieldLabel htmlFor="rcon-server">Server</FieldLabel>
							<OptionSelect
								id="rcon-server"
								onValueChange={(host) => setFilters({ host })}
								options={(data?.online ?? []).map((s) => ({
									label: serverLine(s),
									value: s.id,
								}))}
								placeholder="Select a server"
								value={serverId}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="rcon-command">Command</FieldLabel>
							<CommandInput
								className="font-mono"
								id="rcon-command"
								maxLength={2000}
								onValueChange={setCommand}
								placeholder="sm_kick meanie"
								serverId={serverId}
								value={command}
							/>
						</Field>
						<Button
							busy={run.isPending}
							disabled={!(serverId && command.trim())}
							type="submit"
						>
							Run
						</Button>
					</form>
					{dialog}
					{data?.online.length === 0 ? (
						<p className="mt-3 text-muted-foreground text-xs">
							No server has sent a heartbeat in the last 3 minutes.
						</p>
					) : null}
				</CardContent>
			</Card>
			<PanelCard contentClassName="px-0" title="Recent RCONs">
				{data?.recent.length ? (
					<RecentTable recent={data.recent} />
				) : (
					<EmptyState title="No commands yet" />
				)}
			</PanelCard>
		</div>
	);
}

const ALL_WIDE = "hidden @min-[66rem]:table-cell";
const SOME_WIDE = "hidden @3xl:table-cell";

/**
 * The command takes the room the other columns leave. What has no column at
 * this width stands under it: nothing is cut off.
 */
function RecentTable({ recent }: { recent: RconData["recent"] }) {
	return (
		<div className="@container">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className="pl-4">Command</TableHead>
						<TableHead className={ALL_WIDE}>Response</TableHead>
						<TableHead className={SOME_WIDE}>Server</TableHead>
						<TableHead className={SOME_WIDE}>Issued by</TableHead>
						<TableHead className={SOME_WIDE}>Date</TableHead>
						<TableHead className={ALL_WIDE}>ID</TableHead>
						<TableHead className="pr-4">Executed</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{recent.map((r) => (
						<TableRow key={String(r.id)}>
							<TableCell className="wrap-anywhere w-full min-w-0 max-w-0 whitespace-normal pl-4 text-xs">
								<span className="font-mono">{r.command}</span>
								<pre className="wrap-anywhere mt-1 whitespace-pre-wrap font-mono text-[11px] text-muted-foreground @min-[66rem]:hidden">
									{r.response ?? "No response."}
								</pre>
								<span className="mt-1 flex flex-wrap gap-x-3 text-muted-foreground @min-[66rem]:hidden">
									<span className="font-mono @3xl:hidden">
										{r.server?.address ?? "No server"}
									</span>
									<span className="@3xl:hidden">
										{r.issuer.name ? `${r.issuer.name} ` : ""}
										<span className="font-mono">{r.issuer.steamId}</span>
									</span>
									<RelativeTime
										className="@3xl:hidden"
										date={r.createdAt}
										withTitle
									/>
									<span className="font-mono">ID {r.id}</span>
								</span>
							</TableCell>
							<TableCell className={ALL_WIDE}>
								<pre className="wrap-anywhere w-72 whitespace-pre-wrap font-mono text-[11px] text-muted-foreground">
									{r.response ?? "No response."}
								</pre>
							</TableCell>
							<TableCell className={cn(SOME_WIDE, "font-mono text-xs")}>
								{r.server?.address ?? "-"}
							</TableCell>
							<TableCell className={cn(SOME_WIDE, "text-xs")}>
								<div
									className="max-w-40 truncate"
									title={r.issuer.name || undefined}
								>
									{r.issuer.name || "-"}
								</div>
								<div className="font-mono text-muted-foreground">
									{r.issuer.steamId}
								</div>
							</TableCell>
							<TableCell
								className={cn(SOME_WIDE, "text-muted-foreground text-xs")}
								title={formatDateTime(r.createdAt)}
							>
								<RelativeTime date={r.createdAt} />
							</TableCell>
							<TableCell className={cn(ALL_WIDE, "font-mono text-xs")}>
								{r.id}
							</TableCell>
							<TableCell className="pr-4">
								{r.issued ? (
									<Badge variant="secondary">
										<CheckIcon /> Yes
									</Badge>
								) : (
									<Badge variant="outline">
										<XIcon /> Queued
									</Badge>
								)}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}
