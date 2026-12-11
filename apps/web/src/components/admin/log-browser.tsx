"use client";

import type { ServerLogRow, ServerLogStatus } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { SearchIcon } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { api } from "@/lib/api-client";
import type { CursorPage } from "@/lib/types";
import { errorMessage, LogStatusBadge, TableSkeleton, When } from "./shared";
import { SimpleSelect } from "./simple-select";
import { userHref } from "./users-table";

const STATUS_OPTIONS: { label: string; value: ServerLogStatus | "all" }[] = [
	{ label: "Any status", value: "all" },
	{ label: "Optional", value: "optional" },
	{ label: "Required", value: "required" },
	{ label: "Submitted", value: "submitted" },
	{ label: "Rejected", value: "rejected" },
	{ label: "Not accepted", value: "not_accepted" },
	{ label: "None", value: "none" },
];

/** Full staff audit log (legacy serverlogs) with filters and infinite scroll. */
export function LogBrowser({ actor }: { actor?: string }) {
	const [q, setQ] = useState("");
	const [status, setStatus] = useState<ServerLogStatus | "all">("all");
	const [hostname, setHostname] = useState("all");
	const deferredQ = useDeferredValue(q.trim());

	const hosts = useQuery({
		queryFn: () =>
			api.get<{ hostnames: string[] }>("/api/admin/logs/hostnames"),
		queryKey: ["admin", "logs", "hostnames"],
		staleTime: 5 * 60_000,
	});

	const logs = useInfiniteQuery({
		getNextPageParam: (last: CursorPage<ServerLogRow>) =>
			last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			api.get<CursorPage<ServerLogRow>>("/api/admin/logs", {
				actor,
				cursor: pageParam,
				hostname: hostname === "all" ? undefined : hostname,
				limit: 50,
				q: deferredQ || undefined,
				status: status === "all" ? undefined : status,
			}),
		queryKey: ["admin", "logs", actor, deferredQ, status, hostname],
	});
	const rows = logs.data?.pages.flatMap((p) => p.items) ?? [];

	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<div className="relative min-w-60 flex-1">
					<SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
					<Input
						aria-label="Search logs"
						className="pl-8"
						onChange={(e) => setQ(e.target.value)}
						placeholder="Search descriptions"
						value={q}
					/>
				</div>
				<SimpleSelect
					aria-label="Server"
					onChange={setHostname}
					options={[
						{ label: "All servers", value: "all" },
						...(hosts.data?.hostnames ?? []).map((h) => ({
							label: h,
							value: h,
						})),
					]}
					value={hostname}
				/>
				<SimpleSelect
					aria-label="Status"
					onChange={setStatus}
					options={STATUS_OPTIONS}
					value={status}
				/>
			</div>
			{logs.isPending ? <TableSkeleton rows={12} /> : null}
			{logs.isError ? (
				<p className="text-destructive text-sm">{errorMessage(logs.error)}</p>
			) : null}
			{logs.isSuccess && rows.length === 0 ? (
				<Empty className="bg-card rounded-xl">
					<EmptyHeader>
						<EmptyTitle>No logs</EmptyTitle>
						<EmptyDescription>Nothing matches these filters.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : null}
			{rows.length > 0 ? (
				<div className="bg-card overflow-x-auto rounded-xl">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead className="w-16">ID</TableHead>
								<TableHead className="w-36">Date</TableHead>
								<TableHead className="w-40">Staff</TableHead>
								<TableHead className="w-32">Server</TableHead>
								<TableHead>Description</TableHead>
								<TableHead>Explanation</TableHead>
								<TableHead className="w-28">Status</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{rows.map((r) => (
								<TableRow key={r.id}>
									<TableCell className="text-muted-foreground font-mono text-xs">
										{r.legacyId ?? r.id.slice(-6)}
									</TableCell>
									<TableCell>
										<When date={r.createdAt} />
									</TableCell>
									<TableCell className="max-w-40 truncate text-xs">
										{r.actorId ? (
											<Link
												className="hover:underline"
												href={userHref(r.actorId)}
											>
												{r.name || r.steamId}
											</Link>
										) : (
											r.name || r.steamId || "Unknown"
										)}
									</TableCell>
									<TableCell className="max-w-32 truncate font-mono text-xs">
										{r.hostname}
									</TableCell>
									<TableCell className="min-w-64 text-xs break-words whitespace-normal">
										{r.message}
									</TableCell>
									<TableCell className="text-muted-foreground min-w-40 text-xs break-words whitespace-normal">
										{r.explanation || "None"}
									</TableCell>
									<TableCell>
										<LogStatusBadge status={r.status} />
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			) : null}
			{logs.hasNextPage ? (
				<div className="flex justify-center">
					<Button
						disabled={logs.isFetchingNextPage}
						onClick={() => logs.fetchNextPage()}
						size="sm"
						variant="outline"
					>
						Load more
					</Button>
				</div>
			) : null}
		</div>
	);
}
