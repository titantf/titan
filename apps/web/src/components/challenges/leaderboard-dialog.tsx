"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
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
	CheckIcon,
	ClockIcon,
	PauseIcon,
	PinIcon,
	PlayIcon,
	SkullIcon,
} from "lucide-react";
import { useState } from "react";
import { Num } from "@/components/core/num";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { challengeBoardKey } from "@/lib/live/query-keys";
import { LIVE_PAUSED_META } from "@/lib/live/topics";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import type {
	ChallengeLeaderboardRow,
	Leaderboard,
	SetLeaderboardRow,
} from "./types";
import { UserChip } from "./user-chip";
import { formatDateTime, formatDuration } from "./utils";

export interface LeaderboardTarget {
	id: string;
	type: "challenge" | "set";
}

/** With live refresh on, poll this often while the live stream is down. */
const LIVE_REFRESH_MS = 2000;

function StatusIcon({ status }: { status: ChallengeLeaderboardRow["status"] }) {
	if (status === "completed") {
		return (
			<CheckIcon aria-label="Completed" className="size-4 text-emerald-500" />
		);
	}
	if (status === "disabled") {
		return (
			<SkullIcon
				aria-label="Disabled"
				className="size-4 text-muted-foreground"
			/>
		);
	}
	return (
		<ClockIcon
			aria-label="In progress"
			className="size-4 text-muted-foreground"
		/>
	);
}

function ChallengeRows({ rows }: { rows: ChallengeLeaderboardRow[] }) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Challenger</TableHead>
					<TableHead>Progress</TableHead>
					<TableHead className="text-center">Status</TableHead>
					<TableHead className="text-center">Pinned</TableHead>
					<TableHead>Started</TableHead>
					<TableHead>Completed</TableHead>
					<TableHead>Time taken</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((r, i) => (
					<TableRow key={r.user?.userId ?? i}>
						<TableCell>
							<UserChip user={r.user} />
						</TableCell>
						<TableCell className="font-mono text-xs tabular-nums">
							<span className="font-medium text-sm">
								{r.percent.toFixed(2)}%
							</span>
							<br />
							{r.progress}/{r.points}
						</TableCell>
						<TableCell>
							<div className="flex justify-center">
								<StatusIcon status={r.status} />
							</div>
						</TableCell>
						<TableCell>
							<div className="flex justify-center">
								{r.pinned ? (
									<PinIcon aria-label="Pinned" className="size-4" />
								) : null}
							</div>
						</TableCell>
						<TableCell className="text-xs">
							{formatDateTime(r.receivedAt)}
						</TableCell>
						<TableCell className="text-xs">
							{r.completedAt ? formatDateTime(r.completedAt) : null}
							{!r.completedAt && r.status === "completed"
								? "Not recorded"
								: null}
							{r.status === "completed" ? null : "-"}
						</TableCell>
						<TableCell className="font-mono text-xs">
							{r.timeTakenSeconds === null
								? "-"
								: formatDuration(r.timeTakenSeconds)}
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

function SetRows({ rows }: { rows: SetLeaderboardRow[] }) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Challenger</TableHead>
					<TableHead>Progress</TableHead>
					<TableHead className="text-center">Status</TableHead>
					<TableHead>Started</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((r, i) => (
					<TableRow key={r.user?.userId ?? i}>
						<TableCell>
							<UserChip user={r.user} />
						</TableCell>
						<TableCell className="font-mono text-xs tabular-nums">
							<span className="font-medium text-sm">
								{r.percent.toFixed(2)}%
							</span>
							<br />
							{r.completed}/{r.total}
						</TableCell>
						<TableCell>
							<div className="flex justify-center">
								<StatusIcon
									status={r.status === "completed" ? "completed" : "active"}
								/>
							</div>
						</TableCell>
						<TableCell className="text-xs">
							{formatDateTime(r.receivedAt)}
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

function LeaderboardRows({ board }: { board: Leaderboard }) {
	return (
		<>
			{board.participants > board.rows.length ? (
				<p className="text-muted-foreground text-xs">
					Showing the top <Num value={board.rows.length} /> of{" "}
					<Num value={board.participants} /> players.
				</p>
			) : null}
			{board.type === "challenge" ? (
				<ChallengeRows rows={board.rows} />
			) : (
				<SetRows rows={board.rows} />
			)}
		</>
	);
}

/** Player progress on a challenge or a whole set, with optional 2s live refresh. */
export function LeaderboardDialog({
	target,
	onClose,
}: {
	onClose: () => void;
	target: LeaderboardTarget | null;
}) {
	const [live, setLive] = useState(false);
	const query = useQuery({
		enabled: target !== null,
		queryFn: () =>
			api.get<Leaderboard>(
				`/api/challenges/leaderboards/${target?.type}/${target?.id}`
			),
		// Live refresh off: hints leave the board as loaded.
		meta: live ? undefined : LIVE_PAUSED_META,
		queryKey: challengeBoardKey(target?.type, target?.id),
		refetchInterval: live ? livePoll(LIVE_REFRESH_MS) : false,
	});
	const toggleLive = () => {
		const next = !live;
		setLive(next);
		if (next) {
			// Hints were skipped while paused: catch up at once.
			query.refetch();
		}
		toast(
			next
				? "The active challenge leaderboard will refresh automatically."
				: "The active challenge leaderboard has stopped refreshing."
		);
	};
	const { data } = query;
	const empty = data !== undefined && data.rows.length === 0;
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					setLive(false);
					onClose();
				}
			}}
			open={target !== null}
		>
			<DialogContent className="sm:max-w-4xl">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						{query.isPending ? <Skeleton className="h-5 w-48" /> : null}
						{data && !empty ? data.name : null}
						{empty ? "Nobody has started on this challenge." : null}
						{live ? <Badge variant="outline">Live</Badge> : null}
					</DialogTitle>
					<DialogDescription className="whitespace-pre-line">
						{data && !empty ? data.description || "No description." : null}
					</DialogDescription>
				</DialogHeader>
				{query.isPending ? (
					<div className="space-y-2">
						<Skeleton className="h-10" />
						<Skeleton className="h-10" />
						<Skeleton className="h-10" />
					</div>
				) : null}
				{query.isError ? (
					<QueryError
						error={query.error}
						onRetry={() => query.refetch()}
						title="Couldn't load the leaderboard"
					/>
				) : null}
				{data && !empty ? <LeaderboardRows board={data} /> : null}
				<div>
					<Button
						disabled={!data}
						onClick={toggleLive}
						size="sm"
						variant={live ? "destructive" : "outline"}
					>
						{live ? <PauseIcon /> : <PlayIcon />}
						{live ? "Stop live refresh" : "Start live refresh"}
					</Button>
				</div>
			</DialogContent>
		</Dialog>
	);
}
