import { Badge } from "@hype/ui/components/badge";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";

import { RelativeTime } from "@/components/site/relative-time";

import type { SyncInstall } from "./types";

/** Plugin installs of the server: version, sequence, lag and outbox health. */
export function InstallsTable({ installs }: { installs: SyncInstall[] }) {
	if (installs.length === 0) {
		return <p className="text-muted-foreground text-sm">No installs yet.</p>;
	}
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Install</TableHead>
					<TableHead>Plugin</TableHead>
					<TableHead>Last seq</TableHead>
					<TableHead>Lag</TableHead>
					<TableHead>Outbox</TableHead>
					<TableHead>Last batch</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{installs.map((i) => (
					<TableRow key={i.installId}>
						<TableCell className="font-mono text-xs">
							{i.installId}
							{i.supersededAt ? (
								<Badge className="ml-2" variant="outline">
									superseded
								</Badge>
							) : null}
						</TableCell>
						<TableCell className="text-xs">{i.pluginVersion}</TableCell>
						<TableCell className="font-mono text-xs">
							{i.lastSeq ?? "-"}
						</TableCell>
						<TableCell className="text-xs">
							{i.lagSeconds === null ? "-" : `${i.lagSeconds}s`}
						</TableCell>
						<TableCell className="text-xs">
							<OutboxCell outbox={i.outbox ?? null} />
						</TableCell>
						<TableCell className="text-muted-foreground text-xs">
							{i.lastBatchAt ? <RelativeTime date={i.lastBatchAt} /> : "-"}
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

function OutboxCell({ outbox }: { outbox: SyncInstall["outbox"] }) {
	if (!outbox) {
		return <span className="text-muted-foreground">-</span>;
	}
	return (
		<span className="flex flex-wrap items-center gap-1">
			<span className="font-mono">
				{outbox.depth} rows
				{outbox.depth > 0 ? ` · ${outbox.oldestAgeS}s old` : ""}
			</span>
			{outbox.breaker === "online" ? null : (
				<Badge variant="outline">{outbox.breaker}</Badge>
			)}
			{outbox.deadLetter24h > 0 ? (
				<Badge variant="destructive">
					{outbox.deadLetter24h} dropped (24 h)
				</Badge>
			) : null}
		</span>
	);
}
