"use client";

import type {
	StaffNewsRow,
	StaffNewsState,
} from "@hype/contracts/staff-events-news";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { TableCell, TableRow } from "@hype/ui/components/table";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
	CircleStopIcon,
	EllipsisIcon,
	PencilIcon,
	RepeatIcon,
	Trash2Icon,
} from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { RelativeTime } from "@/components/site/relative-time";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { formatUtcDateTime } from "@/lib/utc";

import { Person } from "../kit/person";
import { StaffTime } from "../kit/staff-time";
import type { Tone } from "../kit/status-pill";
import { StatusPill } from "../kit/status-pill";
import type { NewsEditor } from "./in-game-news-dialog";
import { GAME_NEWS_KEY } from "./in-game-news-dialog";

const STATE: Record<StaffNewsState, { label: string; tone: Tone }> = {
	ended: { label: "Ended", tone: "neutral" },
	live: { label: "Live", tone: "good" },
	scheduled: { label: "Scheduled", tone: "accent" },
};

const fail = (fallback: string) => (error: unknown) =>
	toast.error(error instanceof ApiError ? error.message : fallback);

/** "Ends in 3 days", "Starts in 2 hours", "Ended 5 days ago". */
function Countdown({
	className,
	row,
}: {
	className?: string;
	row: StaffNewsRow;
}) {
	if (row.state === "scheduled") {
		return (
			<RelativeTime className={className} date={row.startsAt} prefix="Starts" />
		);
	}
	return (
		<RelativeTime
			className={className}
			date={row.endsAt}
			prefix={row.state === "live" ? "Ends" : "Ended"}
		/>
	);
}

function NewsActions({
	onEdit,
	row,
}: {
	onEdit: (editor: NewsEditor) => void;
	row: StaffNewsRow;
}) {
	const queryClient = useQueryClient();
	const [confirm, setConfirm] = useState<"end" | "delete" | null>(null);
	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: GAME_NEWS_KEY });
	const end = useMutation({
		mutationFn: () => api.post(`/api/servers/admin/news/${row.id}/end`),
		onError: (error) => {
			fail("Could not end the news")(error);
			refresh();
		},
		onSuccess: () => {
			toast.success("News ended. It left the in-game feed.");
			refresh();
		},
	});
	const remove = useMutation({
		mutationFn: () => api.delete(`/api/servers/admin/news/${row.id}`),
		onError: fail("Could not delete the news"),
		onSuccess: () => {
			toast.success("News deleted");
			refresh();
		},
	});
	const busy = end.isPending || remove.isPending;
	return (
		<div className="flex items-center justify-end gap-1">
			<Button
				aria-label={`Edit ${row.title}`}
				className="hidden md:inline-flex"
				disabled={busy}
				onClick={() => onEdit({ mode: "edit", row })}
				size="icon-sm"
				title="Edit"
				variant="ghost"
			>
				<PencilIcon aria-hidden />
			</Button>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label={`Actions for ${row.title}`}
							disabled={busy}
							size="icon-sm"
							variant="ghost"
						/>
					}
				>
					<EllipsisIcon aria-hidden />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-44">
					<DropdownMenuItem onClick={() => onEdit({ mode: "edit", row })}>
						<PencilIcon aria-hidden /> Edit
					</DropdownMenuItem>
					{row.state === "live" ? (
						<DropdownMenuItem onClick={() => setConfirm("end")}>
							<CircleStopIcon aria-hidden /> End now
						</DropdownMenuItem>
					) : null}
					<DropdownMenuItem onClick={() => onEdit({ mode: "again", row })}>
						<RepeatIcon aria-hidden /> Run again
					</DropdownMenuItem>
					<DropdownMenuItem
						onClick={() => setConfirm("delete")}
						variant="destructive"
					>
						<Trash2Icon aria-hidden /> Delete
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<ConfirmDialog
				confirmLabel="End now"
				description="It leaves the in-game news feed. It stays in this list as ended, and you can run it again."
				onConfirm={() => end.mutate()}
				onOpenChange={(open) => setConfirm(open ? "end" : null)}
				open={confirm === "end"}
				title={`End “${row.title}” now?`}
			/>
			<ConfirmDialog
				confirmLabel="Delete news"
				description={
					row.state === "live"
						? "It is live: deleting takes it out of the game and out of this list. This cannot be undone."
						: "Removes it from this list for good. This cannot be undone."
				}
				destructive
				onConfirm={() => remove.mutate()}
				onOpenChange={(open) => setConfirm(open ? "delete" : null)}
				open={confirm === "delete"}
				title={`Delete “${row.title}”?`}
			/>
		</div>
	);
}

/** One in-game news entry in the staff list. */
export function InGameNewsRow({
	onEdit,
	row,
}: {
	onEdit: (editor: NewsEditor) => void;
	row: StaffNewsRow;
}) {
	const state = STATE[row.state];
	return (
		<TableRow>
			<TableCell className="whitespace-normal py-2.5 pl-3 align-top">
				<p className="break-words font-medium">{row.title}</p>
				{row.body ? (
					<p className="line-clamp-2 whitespace-pre-line break-words text-muted-foreground text-sm">
						{row.body}
					</p>
				) : null}
				{row.link ? (
					<a
						className="block max-w-64 truncate text-xs underline-offset-4 hover:underline md:max-w-sm"
						href={row.link}
						rel="noopener noreferrer"
						target="_blank"
					>
						{row.link}
					</a>
				) : null}
				{/* Phone: the dates have no column of their own. */}
				<p className="mt-1 text-muted-foreground text-xs tabular-nums md:hidden">
					{formatUtcDateTime(row.startsAt)} to {formatUtcDateTime(row.endsAt)}
				</p>
			</TableCell>
			<TableCell className="hidden align-top md:table-cell">
				<StaffTime date={row.startsAt} relative={false} />
				{row.state === "scheduled" ? (
					<Countdown
						className="block text-muted-foreground text-xs"
						row={row}
					/>
				) : null}
			</TableCell>
			<TableCell className="hidden align-top md:table-cell">
				<StaffTime date={row.endsAt} relative={false} />
				{row.state === "scheduled" ? null : (
					<Countdown
						className="block text-muted-foreground text-xs"
						row={row}
					/>
				)}
			</TableCell>
			<TableCell className="align-top">
				<StatusPill dot={row.state === "live"} tone={state.tone}>
					{state.label}
				</StatusPill>
				<Countdown
					className="block text-muted-foreground text-xs md:hidden"
					row={row}
				/>
			</TableCell>
			<TableCell className="hidden align-top lg:table-cell">
				{row.createdBy ? (
					<Person id={row.createdBy.id} name={row.createdBy.name} size="sm" />
				) : (
					<span className="text-muted-foreground">Imported</span>
				)}
			</TableCell>
			<TableCell className="pr-3 align-top">
				<NewsActions onEdit={onEdit} row={row} />
			</TableCell>
		</TableRow>
	);
}
