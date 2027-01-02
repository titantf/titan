"use client";

import type {
	EventDate,
	EventDateChange,
	EventDates,
} from "@hype/contracts/event-dates";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { toastError } from "@/components/commerce/use-api-error";
import { DateField } from "@/components/core/date-field";
import { SettingsCard } from "@/components/core/setting-controls";
import { QueryView } from "@/components/site/query-state";
import { useHydrated } from "@/hooks/use-hydrated";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { api } from "@/lib/api-client";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import { formatUtcDateTime, formatViewerDateTime } from "@/lib/utc";
import { zonePlace } from "@/lib/zone";

const EVENT_DATES_KEY = ["admin", "event-dates"] as const;

const KIND_LABEL: Record<EventDate["kind"], string> = {
	advent: "Advent",
	challengeSet: "Campaign",
	event: "Event",
	legendsHunt: "Legends",
	season: "Season",
};

/** Layout only, never shown. */
const SAMPLE: EventDates = {
	items: [1, 2, 3].map((n) => ({
		endsAt: "2027-01-01T00:00:00.000Z",
		href: null,
		key: `sample-${n}`,
		kind: "event",
		label: "Loading",
		locked: null,
		note: "Loading",
		startsAt: "2026-12-01T00:00:00.000Z",
	})),
};

function EventDateRow({ item }: { item: EventDate }) {
	const queryClient = useQueryClient();
	const { iso: next, onChange, value, zone } = useZonedInput(item.endsAt);
	const [reason, setReason] = useState("");
	// UTC first, so the server's text and the first one here are the same.
	const dateTime = useHydrated() ? formatViewerDateTime : formatUtcDateTime;
	const ends = dateTime(item.endsAt);
	const changed = next !== null && Date.parse(next) !== Date.parse(item.endsAt);
	const save = useMutation({
		mutationFn: () =>
			api.patch<EventDateChange>(
				`/api/admin/event-dates/${encodeURIComponent(item.key)}`,
				{ endsAt: next, reason: reason.trim() }
			),
		onError: (e) => toastError(e, "Could not move the end date"),
		onSuccess: (change) => {
			toast.success(
				`${item.label} now ends ${formatViewerDateTime(change.to)}.`
			);
			setReason("");
			changeLists<EventDate>(
				queryClient,
				EVENT_DATES_KEY,
				(row) => row.key === item.key,
				(row) => ({ ...row, endsAt: change.to })
			);
			queryClient.invalidateQueries({ queryKey: EVENT_DATES_KEY });
		},
	});
	const fieldId = `event-date-${item.key.replace(/[^a-z0-9]/giu, "-")}`;

	return (
		<li className="space-y-3 py-4">
			<div className="flex flex-wrap items-center gap-2">
				<Badge variant="outline">{KIND_LABEL[item.kind]}</Badge>
				<span className="font-medium text-sm">
					{item.href ? (
						<Link className="hover:underline" href={item.href as never}>
							{item.label}
						</Link>
					) : (
						item.label
					)}
				</span>
				{item.locked ? <Badge variant="secondary">{item.locked}</Badge> : null}
			</div>
			<p className="text-muted-foreground text-xs">
				{item.startsAt ? <>Started {dateTime(item.startsAt)}. </> : null}
				Ends <strong className="text-foreground">{ends}</strong>. {item.note}
			</p>
			{item.locked ? null : (
				<form
					className="flex flex-col gap-2 sm:flex-row sm:items-end"
					onSubmit={(e) => {
						e.preventDefault();
						save.mutate();
					}}
				>
					<label className="space-y-1 text-xs" htmlFor={`${fieldId}-end`}>
						<span className="block text-muted-foreground">
							New end ({zonePlace(zone)})
						</span>
						<DateField
							id={`${fieldId}-end`}
							kind="datetime"
							onChange={onChange}
							required
							value={value}
						/>
					</label>
					<label
						className="flex-1 space-y-1 text-xs"
						htmlFor={`${fieldId}-reason`}
					>
						<span className="block text-muted-foreground">
							Reason (staff log)
						</span>
						<Input
							id={`${fieldId}-reason`}
							maxLength={200}
							minLength={3}
							onChange={(e) => setReason(e.target.value)}
							placeholder="Why it moves"
							required
							value={reason}
						/>
					</label>
					<Button
						busy={save.isPending}
						disabled={!changed || reason.trim().length < 3}
						type="submit"
					>
						Move end
					</Button>
				</form>
			)}
		</li>
	);
}

/**
 * Every running event, pass and season with an end date. Reads
 * `GET /api/admin/event-dates` and moves one end with
 * `PATCH /api/admin/event-dates/:key { endsAt, reason }`.
 */
export function EventDatesPanel() {
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<EventDates>("/api/admin/event-dates"),
		queryKey: EVENT_DATES_KEY,
	});

	return (
		<SettingsCard
			description="Moving an end takes effect at once: countdowns, banners, the API and the game read these dates. Rewards settle at the new end."
			id="event-dates"
			title="Running now"
		>
			<QueryView
				data={data}
				empty={
					<p className="text-muted-foreground text-sm">
						Nothing with an end date is running.
					</p>
				}
				error={error}
				errorTitle="Could not load the event dates"
				isEmpty={(value) => value.items.length === 0}
				label="Loading the event dates"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE}
			>
				{({ items }) => (
					<ul className="divide-y">
						{items.map((item) => (
							<EventDateRow item={item} key={`${item.key}:${item.endsAt}`} />
						))}
					</ul>
				)}
			</QueryView>
		</SettingsCard>
	);
}
