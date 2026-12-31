"use client";

// Admin: move the end of the running season (#872). The season-rollover job
// freezes and pays a season once its end has passed, so a later end keeps it
// (and its top 100 rewards) running; the next season starts where it ends.
// Saved with a reason (audited).
import type { SeasonDto, SeasonsResponse } from "@hype/contracts/progression";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { useZonedInput } from "@/hooks/use-zoned-input";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";
import { zonePlace } from "@/lib/zone";

import { SEASON_PLANS_KEY } from "./season-plan-model";
import { Section, SectionEmpty } from "./section";

/** Shared with the season rewards section, so both show the new end. */
const KEY = ["progression", "seasons"] as const;

function withSeason(
	data: SeasonsResponse | undefined,
	season: SeasonDto
): SeasonsResponse | undefined {
	if (!data) {
		return data;
	}
	const swap = (s: SeasonDto) => (s.number === season.number ? season : s);
	return {
		current: data.current ? swap(data.current) : null,
		items: data.items.map(swap),
	};
}

export function SeasonEndAdmin() {
	const queryClient = useQueryClient();
	const seasons = useQuery({
		queryFn: () => api.get<SeasonsResponse>("/api/progression/seasons"),
		queryKey: KEY,
	});
	const current = seasons.data?.current ?? null;
	const { iso, onChange, setInstant, value, zone } = useZonedInput(
		current?.endsAt
	);
	useEffect(() => {
		if (current) {
			setInstant(current.endsAt);
		}
	}, [current, setInstant]);
	const save = useMutation({
		mutationFn: (v: { endsAt: string; number: number; reason: string }) =>
			api.patch<SeasonDto>(`/api/progression/admin/seasons/${v.number}`, {
				endsAt: v.endsAt,
				reason: v.reason,
			}),
		onError: (error) =>
			toast.error(error instanceof ApiError ? error.message : "Request failed"),
		onSuccess: (season) => {
			toast.success(
				`${season.name} now ends ${formatViewerDateTime(season.endsAt)}`
			);
			queryClient.setQueryData<SeasonsResponse>(KEY, (data) =>
				withSeason(data, season)
			);
			// The next seasons start where this one ends.
			queryClient.invalidateQueries({ queryKey: SEASON_PLANS_KEY });
		},
	});

	const running =
		current?.status === "active" && Date.parse(current.endsAt) > Date.now();
	if (!(current && running)) {
		let empty = "No season is running.";
		if (seasons.isError) {
			empty = "Could not load the seasons.";
		} else if (seasons.isPending) {
			empty = "Loading...";
		}
		return (
			<Section title="Season end">
				<SectionEmpty>{empty}</SectionEmpty>
			</Section>
		);
	}
	const changed =
		iso !== null && Date.parse(iso) !== Date.parse(current.endsAt);
	const valid = iso !== null && Date.parse(iso) > Date.now();

	return (
		<Section
			description={`${current.name} started ${formatViewerDateTime(current.startsAt)} and ends ${formatViewerDateTime(current.endsAt)}. Its top 100 are paid when it ends, and the next season starts then.`}
			title="Season end"
		>
			<div className="flex flex-wrap items-end gap-3 px-3 py-2.5">
				<div className="space-y-1">
					<Label htmlFor="season-end">New end ({zonePlace(zone)})</Label>
					<Input
						aria-invalid={iso !== null && !valid}
						className="w-56 tabular-nums"
						id="season-end"
						onChange={(e) => onChange(e.target.value)}
						type="datetime-local"
						value={value}
					/>
				</div>
				<ReasonDialog
					confirmLabel="Move the end"
					description="Players see the new end at once. Rewards are paid at the new end, not the old one."
					onConfirm={(reason) =>
						iso
							? save.mutateAsync({
									endsAt: iso,
									number: current.number,
									reason,
								})
							: undefined
					}
					title={`Move the end of ${current.name}?`}
					trigger={
						<Button
							busy={save.isPending}
							disabled={!(changed && valid)}
							size="sm"
						/>
					}
				>
					Save end
				</ReasonDialog>
			</div>
		</Section>
	);
}
