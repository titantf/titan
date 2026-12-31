"use client";

import type {
	SeasonalEventInput,
	SeasonalEventStatus,
	StaffSeasonalEvent,
	StaffSeasonalEvents,
} from "@hype/contracts/seasonal-events";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { seasonalDates } from "@/components/events/seasonal-dates";
import { SeasonalArt } from "@/components/events/seasonal-events";
import { firstLoadError, QueryState } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { EmptyState } from "../kit/surface";
import { Section, TableSkeleton } from "../shared";
import { SeasonalEventForm } from "./seasonal-form";

const KEY = ["admin", "seasonal-events"] as const;
const PATH = "/api/admin/seasonal-events";

const STATUS_LABELS: Record<SeasonalEventStatus, string> = {
	current: "On now",
	past: "Past",
	upcoming: "Coming up",
};

function EventRow({
	busy,
	event,
	onDelete,
	onEdit,
}: {
	busy: boolean;
	event: StaffSeasonalEvent;
	onDelete: () => void;
	onEdit: () => void;
}) {
	return (
		<li className="flex flex-wrap items-center gap-3 rounded-2xl bg-card p-3">
			<SeasonalArt
				className="aspect-video w-24 shrink-0 rounded-lg"
				event={event}
			/>
			<div className="min-w-40 flex-1 space-y-1">
				<h3 className="font-medium text-sm">{event.title}</h3>
				<p className="text-muted-foreground text-xs">{seasonalDates(event)}</p>
				<div className="flex flex-wrap gap-1.5">
					<Badge variant={event.status === "current" ? "default" : "secondary"}>
						{STATUS_LABELS[event.status]}
					</Badge>
					{event.published ? null : <Badge variant="outline">Hidden</Badge>}
				</div>
			</div>
			<div className="flex items-center gap-2">
				<Button
					aria-label={`Edit ${event.title}`}
					className="h-10 px-4"
					onClick={onEdit}
					variant="secondary"
				>
					Edit
				</Button>
				<ConfirmButton
					busy={busy}
					className="size-10"
					confirmLabel="Delete"
					description="It goes from the Seasonal events page for good. To take it off for a while, edit it and turn off Players can see it."
					destructive
					label={`Delete ${event.title}`}
					onConfirm={onDelete}
					size="icon-sm"
					title={`Delete ${event.title}?`}
					variant="ghost"
				>
					<Trash2Icon />
				</ConfirmButton>
			</div>
		</li>
	);
}

/** Every seasonal event, drafts too, with add, edit and delete. */
export function SeasonalEventsManager() {
	const queryClient = useQueryClient();
	/** The event in the form, "new" for an empty form, null while it is shut. */
	const [open, setOpen] = useState<StaffSeasonalEvent | "new" | null>(null);
	const query = useQuery({
		queryFn: () => api.get<StaffSeasonalEvents>(PATH),
		queryKey: KEY,
	});
	const done = (message: string) => {
		toast.success(message);
		queryClient.invalidateQueries({ queryKey: KEY });
	};
	const failed = (error: unknown) => {
		toast.error(errorMessage(error));
		// Other staff may have changed or deleted the event.
		queryClient.invalidateQueries({ queryKey: KEY });
	};
	const save = useMutation({
		mutationFn: ({ id, input }: { id?: string; input: SeasonalEventInput }) =>
			id
				? api.put<StaffSeasonalEvent>(`${PATH}/${id}`, input)
				: api.post<StaffSeasonalEvent>(PATH, input),
		onError: failed,
		onSuccess: () => {
			setOpen(null);
			done("Saved. Players see it within a couple of minutes.");
		},
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.delete<{ ok: true }>(`${PATH}/${id}`),
		onError: failed,
		onSuccess: (_answer, id) => {
			changeLists<StaffSeasonalEvent>(
				queryClient,
				KEY,
				(row) => row.id === id,
				() => null
			);
			done("Event deleted.");
		},
	});
	const items = query.data?.items ?? [];
	const editing = open === "new" || open === null ? undefined : open;
	return (
		<Section
			actions={
				<Button className="h-10 px-4" onClick={() => setOpen("new")}>
					<PlusIcon /> Add an event
				</Button>
			}
			description="Newest first. Dates are in UTC."
			title="Events"
		>
			<QueryState
				empty={
					<EmptyState
						hint="Add the first one and it shows on the Seasonal events page."
						icon={CalendarIcon}
						title="No seasonal events"
					/>
				}
				error={firstLoadError(query)}
				errorTitle="Couldn't load the events"
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<TableSkeleton />}
			>
				<ul className="grid gap-2">
					{items.map((event) => (
						<EventRow
							busy={remove.isPending}
							event={event}
							key={event.id}
							onDelete={() => remove.mutate(event.id)}
							onEdit={() => setOpen(event)}
						/>
					))}
				</ul>
			</QueryState>
			{open ? (
				<SeasonalEventForm
					busy={save.isPending}
					event={editing}
					onClose={() => setOpen(null)}
					onSave={(input, saved) =>
						save.mutate(
							{
								id: editing?.id,
								input: { ...input, version: editing?.version },
							},
							{ onSuccess: saved }
						)
					}
				/>
			) : null}
		</Section>
	);
}
