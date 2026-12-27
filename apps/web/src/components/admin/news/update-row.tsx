"use client";

import type {
	StaffUpdateRow,
	StaffUpdateState,
} from "@hype/contracts/staff-updates";
import {
	UPDATE_SOURCE_LABELS,
	updateLabel,
} from "@hype/contracts/updates-limits";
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
	ArrowRightIcon,
	CircleStopIcon,
	EllipsisIcon,
	EyeOffIcon,
	PencilIcon,
	Trash2Icon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { ApiError, api } from "@/lib/api-client";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";

import { Person } from "../kit/person";
import { StaffTime } from "../kit/staff-time";
import { StatusPill, type Tone } from "../kit/status-pill";
import { STAFF_UPDATES_KEY, type UpdateEditor } from "./update-dialog";
import { shownOn } from "./update-form";

const STATE: Record<StaffUpdateState, { label: string; tone: Tone }> = {
	hidden: { label: "Hidden", tone: "neutral" },
	live: { label: "Out", tone: "good" },
	scheduled: { label: "Scheduled", tone: "accent" },
};

type Action = "delete" | "end" | "hide";

/** What each action says before and after it is done. */
const ACTIONS: Record<
	Action,
	{ confirm: string; done: string; effect: string; failed: string }
> = {
	delete: {
		confirm: "Delete update",
		done: "Update deleted",
		effect:
			"It is gone everywhere, with its likes and comments. This cannot be undone. To keep them, hide it instead.",
		failed: "Could not delete the update",
	},
	end: {
		confirm: "Take it out",
		done: "It no longer shows in game",
		effect: "Players no longer see it in game. It stays on the site.",
		failed: "Could not take it out of the game",
	},
	hide: {
		confirm: "Hide update",
		done: "Update hidden",
		effect:
			"Players no longer see it anywhere. Nothing is lost: edit it to show it again.",
		failed: "Could not hide the update",
	},
};

const titleOf = (action: Action, title: string): string => {
	if (action === "end") {
		return `Take “${title}” out of the game?`;
	}
	return action === "hide" ? `Hide “${title}”?` : `Delete “${title}”?`;
};

/** The row once the action is done; null: it is gone. */
const after = (action: Action, row: StaffUpdateRow): StaffUpdateRow | null => {
	if (action === "delete") {
		return null;
	}
	return action === "hide"
		? { ...row, state: "hidden" }
		: { ...row, gameUntil: null };
};

const send = (action: Action, id: string): Promise<unknown> =>
	action === "delete"
		? api.delete(`/api/updates/admin/${id}`)
		: api.post(`/api/updates/admin/${id}/${action}`);

function UpdateActions({
	onEdit,
	row,
}: {
	onEdit: (editor: UpdateEditor) => void;
	row: StaffUpdateRow;
}) {
	const queryClient = useQueryClient();
	const [asked, setAsked] = useState<Action>("hide");
	const [open, setOpen] = useState(false);
	const change = useMutation({
		mutationFn: (action: Action) => send(action, row.id),
		onError: (error, action) =>
			toast.error(
				error instanceof ApiError ? error.message : ACTIONS[action].failed
			),
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: STAFF_UPDATES_KEY });
		},
		onSuccess: (_result, action) => {
			toast.success(ACTIONS[action].done);
			changeLists<StaffUpdateRow>(
				queryClient,
				STAFF_UPDATES_KEY,
				({ id }) => id === row.id,
				(update) => after(action, update)
			);
		},
	});
	const ask = (action: Action) => {
		setAsked(action);
		setOpen(true);
	};
	const out = row.state === "live";
	return (
		<div className="flex items-center justify-end gap-1">
			<Button
				aria-label={`Edit ${row.title}`}
				busy={change.isPending}
				className="hidden md:inline-flex"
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
							busy={change.isPending}
							size="icon-sm"
							variant="ghost"
						/>
					}
				>
					<EllipsisIcon aria-hidden />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-52">
					<DropdownMenuItem onClick={() => onEdit({ mode: "edit", row })}>
						<PencilIcon aria-hidden /> Edit
					</DropdownMenuItem>
					{out ? (
						<DropdownMenuItem render={<Link href={row.href as Route} />}>
							<ArrowRightIcon aria-hidden /> Open on the site
						</DropdownMenuItem>
					) : null}
					{out && row.gameUntil ? (
						<DropdownMenuItem onClick={() => ask("end")}>
							<CircleStopIcon aria-hidden /> Take out of the game
						</DropdownMenuItem>
					) : null}
					{row.state === "hidden" ? null : (
						<DropdownMenuItem onClick={() => ask("hide")}>
							<EyeOffIcon aria-hidden /> Hide
						</DropdownMenuItem>
					)}
					{row.source === "titan" ? (
						<DropdownMenuItem
							onClick={() => ask("delete")}
							variant="destructive"
						>
							<Trash2Icon aria-hidden /> Delete
						</DropdownMenuItem>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>
			<ConfirmDialog
				confirmLabel={ACTIONS[asked].confirm}
				description={ACTIONS[asked].effect}
				destructive={asked !== "end"}
				onConfirm={() => change.mutate(asked)}
				onOpenChange={setOpen}
				open={open}
				title={titleOf(asked, row.title)}
			/>
		</div>
	);
}

/** One update in the staff list. */
export function UpdateRow({
	onEdit,
	row,
}: {
	onEdit: (editor: UpdateEditor) => void;
	row: StaffUpdateRow;
}) {
	const state = STATE[row.state];
	const label = updateLabel(row.type);
	const places = shownOn(row).join(", ");
	return (
		<TableRow>
			<TableCell className="whitespace-normal py-2.5 pl-3 align-top">
				<p className="break-words font-medium">
					{label ? (
						<StatusPill className="mr-1.5" tone="neutral">
							{label}
						</StatusPill>
					) : null}
					{row.title}
				</p>
				<p className="line-clamp-2 break-words text-muted-foreground text-sm">
					{row.summary}
				</p>
				{/* Phone: the places and the date have no column of their own. */}
				<p className="mt-1 text-muted-foreground text-xs tabular-nums md:hidden">
					{formatViewerDateTime(row.date)}
					{places ? ` · ${places}` : ""}
				</p>
			</TableCell>
			<TableCell className="hidden whitespace-normal align-top text-sm md:table-cell">
				{places || <span className="text-muted-foreground">Nowhere</span>}
				{row.gameUntil ? (
					<span className="block text-muted-foreground text-xs tabular-nums">
						In game until {formatViewerDateTime(row.gameUntil)}
					</span>
				) : null}
			</TableCell>
			<TableCell className="hidden align-top md:table-cell">
				<StaffTime date={row.date} />
			</TableCell>
			<TableCell className="align-top">
				<StatusPill dot={row.state === "live"} tone={state.tone}>
					{state.label}
				</StatusPill>
			</TableCell>
			<TableCell className="hidden align-top lg:table-cell">
				{row.createdBy ? (
					<Person
						avatar={row.createdBy.avatar}
						id={row.createdBy.id}
						name={row.createdBy.name}
						size="sm"
						steamId={row.createdBy.steamId}
					/>
				) : (
					<span className="text-muted-foreground">
						{UPDATE_SOURCE_LABELS[row.source]}
					</span>
				)}
			</TableCell>
			<TableCell className="pr-3 align-top">
				<UpdateActions onEdit={onEdit} row={row} />
			</TableCell>
		</TableRow>
	);
}
