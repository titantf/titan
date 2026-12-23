"use client";

// Admin > Servers > Maps: set or clear when the next map rotation update lands
// (#427). The public Maps page counts down to it; nothing shows when none is set.
import type { MapNextUpdate } from "@hype/contracts/maps";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ZonedDateTimeField } from "@/components/admin/news/utc-field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { fromViewerInput, toViewerInput } from "@/lib/utc";
import { viewerZone, zonePlace } from "@/lib/zone";
import { shiftInput } from "@/lib/zoned-input";

const NEXT_UPDATE_KEY = ["maps", "next-update"] as const;
const DAY_MS = 86_400_000;

/** In `days` days at 18:00 in `zone`, the usual evening slot. */
function daysAhead(days: number, zone: string): string {
	const day = shiftInput(toViewerInput(new Date(), zone), days * DAY_MS);
	return `${day.slice(0, 10)}T18:00`;
}

const QUICK = [
	{ days: 1, hint: "tomorrow", label: "Tomorrow, 18:00" },
	{ days: 7, hint: "one week from now", label: "In a week, 18:00" },
	{ days: 14, hint: "two weeks from now", label: "In two weeks, 18:00" },
];

export function NextUpdateDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const queryClient = useQueryClient();
	const current = useQuery({
		enabled: open,
		queryFn: () =>
			api.get<MapNextUpdate>("/api/maps/next-update", undefined, {
				cache: "no-store",
			}),
		queryKey: NEXT_UPDATE_KEY,
	});
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				{current.data ? (
					<NextUpdateForm
						current={current.data}
						onDone={(next) => {
							queryClient.setQueryData(NEXT_UPDATE_KEY, next);
							onOpenChange(false);
						}}
					/>
				) : (
					<DialogHeader>
						<DialogTitle>Next map update</DialogTitle>
						<DialogDescription>
							{current.isError
								? "Could not load the current date."
								: "Loading..."}
						</DialogDescription>
					</DialogHeader>
				)}
			</DialogContent>
		</Dialog>
	);
}

function NextUpdateForm({
	current,
	onDone,
}: {
	current: MapNextUpdate;
	onDone: (next: MapNextUpdate) => void;
}) {
	const [opensAt] = useState(
		() => current.at ?? fromViewerInput(daysAhead(7, viewerZone()))
	);
	const { iso, onChange, value: at, zone } = useZonedInput(opensAt);
	const [note, setNote] = useState(current.note);
	const form = useFormErrors();
	const save = useMutation({
		mutationFn: (body: { at: string | null; note: string }) =>
			api.put<MapNextUpdate>("/api/servers/admin/maps/next-update", body),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not save the date")),
		onSuccess: (next) => {
			toast.success(
				next.at ? "The Maps page now counts down to it." : "Countdown removed."
			);
			onDone(next);
		},
	});
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() => save.mutate({ at: iso, note: note.trim() }),
				() => ({
					"next-update-at":
						iso && new Date(iso).getTime() > Date.now()
							? null
							: "Pick a time in the future.",
				})
			)}
		>
			<DialogHeader>
				<DialogTitle>Next map update</DialogTitle>
				<DialogDescription>
					The Maps page counts down to this time. It hides itself once the time
					passes.
				</DialogDescription>
			</DialogHeader>
			<ZonedDateTimeField
				error={form.error("next-update-at")}
				id="next-update-at"
				invalid={form.invalid("next-update-at")}
				label="Update time"
				onChange={(value) => {
					onChange(value);
					form.clear("next-update-at");
				}}
				quick={QUICK.map(({ days, hint, label }) => ({
					hint: `Set the update to ${hint} at 18:00 (${zonePlace(zone)})`,
					label,
					value: () => daysAhead(days, zone),
				}))}
				value={at}
				zone={zone}
			/>
			<Field>
				<FieldLabel htmlFor="next-update-note">Note (optional)</FieldLabel>
				<Input
					id="next-update-note"
					maxLength={140}
					onChange={(e) => setNote(e.target.value)}
					placeholder="12 new MvM maps"
					value={note}
				/>
			</Field>
			<DialogFooter>
				{current.at ? (
					<Button
						disabled={save.isPending}
						onClick={() => save.mutate({ at: null, note: "" })}
						type="button"
						variant="ghost"
					>
						Remove countdown
					</Button>
				) : null}
				<Button disabled={save.isPending} type="submit">
					Save
				</Button>
			</DialogFooter>
		</form>
	);
}
