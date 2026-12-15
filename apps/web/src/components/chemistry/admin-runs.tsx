"use client";

import type { ChemistryAdminRow } from "@hype/contracts/chemistry";
import { Button } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { qualityColor } from "@/lib/items";

const STATUSES = ["all", "active", "completed", "abandoned"] as const;
type Status = (typeof STATUSES)[number];

interface Page {
	items: ChemistryAdminRow[];
	page: number;
	pages: number;
	total: number;
}

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

/** Staff, read only: every Chemistry Set run, newest first. */
export function AdminRuns() {
	const [status, setStatus] = useState<Status>("all");
	const [page, setPage] = useState(1);
	const query = useQuery({
		queryFn: () => api.get<Page>("/api/chemistry/admin/sets", { page, status }),
		queryKey: ["chemistry", "admin", status, page],
	});
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap gap-2">
				{STATUSES.map((s) => (
					<Button
						key={s}
						onClick={() => {
							setStatus(s);
							setPage(1);
						}}
						size="sm"
						variant={s === status ? "default" : "outline"}
					>
						{s[0]?.toUpperCase()}
						{s.slice(1)}
					</Button>
				))}
			</div>
			{query.error ? (
				<QueryError error={query.error} onRetry={() => query.refetch()} />
			) : (
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Player</TableHead>
							<TableHead>Set</TableHead>
							<TableHead>Progress</TableHead>
							<TableHead>Status</TableHead>
							<TableHead>Started</TableHead>
							<TableHead>Ended</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{query.data?.items.map((row) => (
							<TableRow key={row.id}>
								<TableCell>
									{row.player.name}
									<span className="block text-muted-foreground text-xs">
										{row.player.steamId}
									</span>
								</TableCell>
								<TableCell>
									<span style={{ color: qualityColor(row.rarity) }}>
										{row.rarity}
									</span>{" "}
									<ColouredText text={row.target.name} />
								</TableCell>
								<TableCell className="tabular-nums">
									{row.added} of {row.needed}
								</TableCell>
								<TableCell>{row.status}</TableCell>
								<TableCell>{day(row.startedAt)}</TableCell>
								<TableCell>{day(row.endedAt)}</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			)}
			{query.data && query.data.total === 0 ? (
				<p className="text-muted-foreground text-sm">No sets yet.</p>
			) : null}
			{query.data && query.data.pages > 1 ? (
				<div className="flex items-center gap-2">
					<Button
						disabled={page <= 1}
						onClick={() => setPage(page - 1)}
						size="sm"
						variant="outline"
					>
						Previous
					</Button>
					<span className="text-sm tabular-nums">
						Page {query.data.page} of {query.data.pages}
					</span>
					<Button
						disabled={page >= query.data.pages}
						onClick={() => setPage(page + 1)}
						size="sm"
						variant="outline"
					>
						Next
					</Button>
				</div>
			) : null}
		</div>
	);
}
