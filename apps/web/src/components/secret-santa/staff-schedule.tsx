"use client";

import { dollarsToCents } from "@hype/contracts/money";
import {
	SANTA_SCHEDULE_KEYS,
	SANTA_SCHEDULE_LABELS,
	type SantaEventView,
	type SantaScheduleKey,
} from "@hype/contracts/secret-santa";
import type { SantaStaffOverview } from "@hype/contracts/secret-santa-staff";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { DateField } from "@/components/core/date-field";
import { Credits } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { useHydrated } from "@/hooks/use-hydrated";
import { useShownZone } from "@/hooks/use-viewer-zone";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";
import { formatUtcDateTime, formatViewerDateTime } from "@/lib/utc";
import { zonePlace } from "@/lib/zone";
import {
	inZone,
	storedDraft,
	typedDraft,
	type ZonedDraft,
} from "@/lib/zoned-input";

import { SANTA_KEY } from "./use-santa";

const BASE = "/api/secret-santa/admin";

function useStaffAction<T>(run: (input: T) => Promise<unknown>, done: string) {
	const client = useQueryClient();
	return useMutation({
		mutationFn: run,
		// Also after an error: it may have been saved, or changed by someone else.
		onSettled: () => {
			client.invalidateQueries({ queryKey: SANTA_KEY });
		},
		onSuccess: () => {
			toast.success(done);
		},
	});
}

/**
 * Root: move the stage times that have not passed. Times are typed on the
 * viewer's own clock and saved as UTC instants (#1476).
 */
export function ScheduleEditor({
	event,
	editable,
}: {
	event: SantaEventView;
	editable: SantaStaffOverview["editable"];
}) {
	const id = useId();
	const zone = useShownZone();
	// UTC first, so the server's text and the first one here are the same.
	const dateTime = useHydrated() ? formatViewerDateTime : formatUtcDateTime;
	const [draft, setDraft] = useState<
		Partial<Record<SantaScheduleKey, ZonedDraft>>
	>({});
	const changed = SANTA_SCHEDULE_KEYS.filter((key) => {
		const typed = draft[key];
		return (
			typed !== undefined &&
			(typed.instant === null ||
				Date.parse(typed.instant) !== Date.parse(event.schedule[key]))
		);
	});
	const incomplete = changed.some((key) => !draft[key]?.instant);
	const save = useStaffAction(
		(reason: string) =>
			api.patch(`${BASE}/schedule`, {
				reason,
				...Object.fromEntries(changed.map((key) => [key, draft[key]?.instant])),
			}),
		"Schedule saved."
	);
	return (
		<div className="space-y-3">
			<h3 className="font-semibold">Schedule ({zonePlace(zone)})</h3>
			<ul className="grid gap-2 sm:grid-cols-2">
				{SANTA_SCHEDULE_KEYS.map((key) => {
					const open = editable.includes(key);
					const at = event.schedule[key];
					return (
						<li className="space-y-1 rounded-xl bg-tint p-3" key={key}>
							<Label htmlFor={`${id}-${key}`}>
								{SANTA_SCHEDULE_LABELS[key]}
							</Label>
							<DateField
								disabled={!open}
								id={`${id}-${key}`}
								kind="datetime"
								onChange={(typed) =>
									setDraft({
										...draft,
										[key]: typedDraft(typed, zone, at),
									})
								}
								value={inZone(draft[key] ?? storedDraft(at), zone).text}
							/>
							<p className="text-muted-foreground text-xs">
								{open
									? `Now ${dateTime(at)}`
									: `${dateTime(at)}: passed, fixed`}
							</p>
						</li>
					);
				})}
			</ul>
			<div className="flex flex-wrap items-center gap-3">
				<ReasonDialog
					confirmLabel="Save schedule"
					description={`${changed.length === 1 ? "1 time changes" : `${changed.length} times change`}. Players see the new dates at once; the jobs follow them. Stages must stay in order, at least 1 hour apart.`}
					onConfirm={(reason) =>
						save.mutateAsync(reason, { onSuccess: () => setDraft({}) })
					}
					title="Change the schedule?"
					trigger={
						<Button
							busy={save.isPending}
							disabled={changed.length === 0 || incomplete}
						/>
					}
				>
					Save schedule
				</ReasonDialog>
				{changed.length > 0 ? (
					<Button onClick={() => setDraft({})} variant="ghost">
						Reset
					</Button>
				) : null}
			</div>
		</div>
	);
}

/** Root: the per-item minimum of this event, in credits. */
export function MinimumEditor({ event }: { event: SantaEventView }) {
	const id = useId();
	const [value, setValue] = useState("");
	const [error, setError] = useState("");
	const cents = value.trim() === "" ? null : dollarsToCents(value.trim());
	const save = useStaffAction(
		(reason: string) =>
			api.patch(`${BASE}/minimum`, { minItemValueCents: cents, reason }),
		"Minimum saved."
	);
	return (
		<div className="space-y-2">
			<h3 className="font-semibold">Minimum per item</h3>
			<p className="text-muted-foreground text-sm">
				Each gift item must be worth more than{" "}
				<span className="font-semibold text-foreground tabular-nums">
					<Credits cents={event.minItemValueCents} />
				</span>{" "}
				at the shop price. It can change until joining closes.
			</p>
			<div className="flex flex-wrap items-end gap-2">
				<div className="space-y-1">
					<Label htmlFor={`${id}-min`}>New minimum (credits, dollars)</Label>
					<Input
						aria-describedby={error ? `${id}-error` : undefined}
						aria-invalid={error ? true : undefined}
						className="w-40"
						id={`${id}-min`}
						inputMode="decimal"
						onChange={(e) => {
							setValue(e.target.value);
							setError("");
						}}
						placeholder="5.00"
						value={value}
					/>
				</div>
				{cents === null ? (
					<Button
						onClick={() => setError("Enter an amount like 5.00.")}
						variant="outline"
					>
						Change minimum
					</Button>
				) : (
					<ReasonDialog
						confirmLabel="Change minimum"
						description={`The minimum per item goes from ${formatCredits(event.minItemValueCents, { unit: true })} to ${formatCredits(cents, { unit: true })}. Gifts already in stay as they are.`}
						onConfirm={(reason) =>
							save.mutateAsync(reason, { onSuccess: () => setValue("") })
						}
						title="Change the minimum?"
						trigger={<Button busy={save.isPending} variant="outline" />}
					>
						Change minimum
					</ReasonDialog>
				)}
			</div>
			{error ? (
				<p className="text-destructive text-sm" id={`${id}-error`}>
					{error}
				</p>
			) : null}
		</div>
	);
}

/** Root: cancel the event. Every gift returns to its giver. */
export function CancelEvent({ event }: { event: SantaEventView }) {
	const cancel = useStaffAction(
		(reason: string) => api.post(`${BASE}/cancel`, { reason }),
		"Event cancelled. Gifts were returned."
	);
	const tooLate = ["open", "done"].includes(event.stage);
	return (
		<div className="space-y-2">
			<h3 className="font-semibold">Cancel the event</h3>
			<p className="text-muted-foreground text-sm">
				{tooLate
					? "Parcels can already be opened, so the event can no longer be cancelled."
					: "Every gift that is in goes back to its giver's inventory. Players see your reason."}
			</p>
			{tooLate ? null : (
				<ReasonDialog
					confirmLabel="Cancel the event"
					description="This cannot be undone. Every gift returns to its giver's inventory and all players are notified. The reason is shown to players."
					destructive
					onConfirm={(reason) => cancel.mutateAsync(reason)}
					title={`Cancel Secret Santa ${event.year}?`}
					trigger={<Button busy={cancel.isPending} variant="destructive" />}
				>
					Cancel the event
				</ReasonDialog>
			)}
		</div>
	);
}
