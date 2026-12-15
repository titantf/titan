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
import { Credits } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";

import { utcStamp } from "./format";
import { SANTA_KEY } from "./use-santa";

const BASE = "/api/secret-santa/admin";
const YEAR_RE = /^20\d\d$/;

/** "2026-12-11T00:00" (UTC) for a datetime-local input. */
const toField = (iso: string) => iso.slice(0, 16);
/** The field's value read as UTC. */
const fromField = (value: string) => `${value}:00.000Z`;

function useStaffAction<T>(run: (input: T) => Promise<unknown>, done: string) {
	const client = useQueryClient();
	return useMutation({
		mutationFn: run,
		onSuccess: () => {
			toast.success(done);
			client.invalidateQueries({ queryKey: SANTA_KEY });
		},
	});
}

/** Root: move the stage times that have not passed. Times are typed in UTC. */
export function ScheduleEditor({
	event,
	editable,
}: {
	event: SantaEventView;
	editable: SantaStaffOverview["editable"];
}) {
	const id = useId();
	const [draft, setDraft] = useState<Partial<Record<SantaScheduleKey, string>>>(
		{}
	);
	const changed = SANTA_SCHEDULE_KEYS.filter((key) => {
		const value = draft[key];
		return value !== undefined && value !== toField(event.schedule[key]);
	});
	const save = useStaffAction(
		(reason: string) =>
			api.patch(`${BASE}/schedule`, {
				reason,
				...Object.fromEntries(
					changed.map((key) => [key, fromField(draft[key] ?? "")])
				),
			}),
		"Schedule saved."
	);
	return (
		<div className="space-y-3">
			<h3 className="font-semibold">Schedule (UTC)</h3>
			<ul className="grid gap-2 sm:grid-cols-2">
				{SANTA_SCHEDULE_KEYS.map((key) => {
					const open = editable.includes(key);
					return (
						<li className="space-y-1 rounded-xl bg-tint p-3" key={key}>
							<Label htmlFor={`${id}-${key}`}>
								{SANTA_SCHEDULE_LABELS[key]}
							</Label>
							<Input
								disabled={!open}
								id={`${id}-${key}`}
								onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
								type="datetime-local"
								value={draft[key] ?? toField(event.schedule[key])}
							/>
							<p className="text-muted-foreground text-xs">
								{open
									? `Now ${utcStamp(event.schedule[key])}`
									: `${utcStamp(event.schedule[key])}: passed, fixed`}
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
						save.mutate(reason, { onSuccess: () => setDraft({}) })
					}
					title="Change the schedule?"
					trigger={<Button disabled={changed.length === 0 || save.isPending} />}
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
				at the shop price. After sign-ups close it can only be lowered.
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
						description={`The minimum per item goes from ${formatCredits(event.minItemValueCents)} to ${formatCredits(cents)}. Gifts already wrapped stay as they are.`}
						onConfirm={(reason) =>
							save.mutate(reason, { onSuccess: () => setValue("") })
						}
						title="Change the minimum?"
						trigger={<Button disabled={save.isPending} variant="outline" />}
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

/** Root: cancel the event. Every wrapped parcel returns to its giver. */
export function CancelEvent({ event }: { event: SantaEventView }) {
	const cancel = useStaffAction(
		(reason: string) => api.post(`${BASE}/cancel`, { reason }),
		"Event cancelled. Wrapped gifts were returned."
	);
	const tooLate = ["open", "done"].includes(event.stage);
	return (
		<div className="space-y-2">
			<h3 className="font-semibold">Cancel the event</h3>
			<p className="text-muted-foreground text-sm">
				{tooLate
					? "Parcels can already be opened, so the event can no longer be cancelled."
					: "Every wrapped parcel is unwrapped and its items return to the giver. Nobody is banned. Players see your reason."}
			</p>
			{tooLate ? null : (
				<ReasonDialog
					confirmLabel="Cancel the event"
					description="This cannot be undone. Every wrapped gift returns to its giver's inventory and all players are notified. The reason is shown to players."
					destructive
					onConfirm={(reason) => cancel.mutate(reason)}
					title={`Cancel Secret Santa ${event.year}?`}
					trigger={<Button disabled={cancel.isPending} variant="destructive" />}
				>
					Cancel the event
				</ReasonDialog>
			)}
		</div>
	);
}

/** Root: create the event of a year with the default schedule. */
export function CreateEvent() {
	const id = useId();
	const [year, setYear] = useState(String(new Date().getUTCFullYear()));
	const create = useStaffAction(
		(reason: string) =>
			api.post(`${BASE}/events`, { reason, year: Number(year) }),
		"Event created."
	);
	const valid = YEAR_RE.test(year);
	return (
		<div className="space-y-2">
			<h3 className="font-semibold">Create an event</h3>
			<p className="text-muted-foreground text-sm">
				Uses the default schedule (sign-ups 1 to 10 December, opening on 25
				December, all 00:00 UTC). Times that are still ahead can be changed
				afterwards. While the default sign-up window is running the event is
				created by itself, so this is for a later year.
			</p>
			<div className="flex flex-wrap items-end gap-2">
				<div className="space-y-1">
					<Label htmlFor={`${id}-year`}>Year</Label>
					<Input
						className="w-28"
						id={`${id}-year`}
						inputMode="numeric"
						onChange={(e) => setYear(e.target.value)}
						value={year}
					/>
				</div>
				<ReasonDialog
					confirmLabel="Create event"
					description={`Creates Secret Santa ${year}. Sign-ups open at the scheduled time.`}
					onConfirm={(reason) => create.mutate(reason)}
					title={`Create Secret Santa ${year}?`}
					trigger={<Button disabled={!valid || create.isPending} />}
				>
					Create event
				</ReasonDialog>
			</div>
		</div>
	);
}
