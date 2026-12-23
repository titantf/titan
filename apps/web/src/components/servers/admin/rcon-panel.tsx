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
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, TerminalIcon, XIcon } from "lucide-react";
import { useState } from "react";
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

/** Legacy /admin/rcon: queue a console command for a live server. */
export function RconPanel() {
	const queryClient = useQueryClient();
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<RconData>("/api/servers/admin/rcon"),
		queryKey: ADMIN_RCON_KEY,
		refetchInterval: livePoll(10_000),
	});
	const [serverId, setServerId] = useState("");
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

	const { ask, dialog } = useRconConfirm(run.mutate);

	if (isPending) {
		return <Skeleton className="h-64 w-full" />;
	}
	if (error) {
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
						<TerminalIcon className="size-4" /> Remote command
					</CardTitle>
				</CardHeader>
				<CardContent>
					<form
						className="grid gap-3 md:grid-cols-[minmax(0,320px)_1fr_auto] md:items-end"
						onSubmit={(e) => {
							e.preventDefault();
							if (serverId && command.trim() && !run.isPending) {
								ask(command);
							}
						}}
					>
						<Field>
							<FieldLabel>Server</FieldLabel>
							<Select
								onValueChange={(v) => setServerId(String(v ?? ""))}
								value={serverId}
							>
								<SelectTrigger aria-label="Server" className="w-full">
									<SelectValue placeholder="- Select a server -" />
								</SelectTrigger>
								<SelectContent>
									{(data?.online ?? []).map((s) => (
										<SelectItem key={s.id} value={s.id}>
											{s.countryId} - {s.hostname} - {s.map} - {s.address}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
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
							disabled={!(serverId && command.trim()) || run.isPending}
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
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead className="pl-4">ID</TableHead>
							<TableHead>Date</TableHead>
							<TableHead>Server</TableHead>
							<TableHead>Issued by</TableHead>
							<TableHead>Command</TableHead>
							<TableHead>Response</TableHead>
							<TableHead className="pr-4">Executed</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{(data?.recent ?? []).map((r) => (
							<TableRow key={String(r.id)}>
								<TableCell className="pl-4 font-mono text-xs">{r.id}</TableCell>
								<TableCell
									className="whitespace-nowrap text-muted-foreground text-xs"
									title={formatDateTime(r.createdAt)}
								>
									<RelativeTime date={r.createdAt} />
								</TableCell>
								<TableCell className="font-mono text-xs">
									{r.server?.address ?? "-"}
								</TableCell>
								<TableCell className="text-xs">
									{r.issuer.name || "-"}
									<div className="font-mono text-muted-foreground">
										{r.issuer.steamId}
									</div>
								</TableCell>
								<TableCell className="max-w-64 truncate font-mono text-xs">
									{r.command}
								</TableCell>
								<TableCell className="max-w-72">
									<pre className="whitespace-pre-wrap font-mono text-[11px] text-muted-foreground">
										{r.response ?? "No response."}
									</pre>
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
			</PanelCard>
		</div>
	);
}
