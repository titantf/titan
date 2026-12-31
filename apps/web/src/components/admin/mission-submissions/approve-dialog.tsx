"use client";

// "Set where it plays" on a mission sent in (titantf/titan#1490): an admin
// picks the places and its difficulty, then staff vote on it (#1824). What
// would go wrong on those servers shows before that.
import {
	MISSION_APPROVE_TARGETS_MAX,
	type MissionSubmissionDetail,
} from "@hype/contracts/mission-submissions";
import {
	MISSION_TIER_LABELS,
	MISSION_TIERS,
	type MissionTier,
} from "@hype/contracts/staff-map-pools";
import { missionTargetKey } from "@hype/contracts/staff-mission-pools";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Spinner } from "@hype/ui/components/spinner";
import { MapPinIcon } from "lucide-react";
import { useId, useState } from "react";

import { fixesOf } from "@/components/mvm/mission-review-text";
import { ReviewChecks } from "@/components/mvm/review-checks";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { useFormErrors } from "@/hooks/use-form-errors";
import { countLabel } from "@/lib/format";

import { useMissionTargets, usePropose } from "./submission-queries";
import { serversReached, warningsOn } from "./submission-text";
import { TargetPicker } from "./target-picker";
import { WarningLines } from "./warning-lines";

const TIER_OPTIONS = MISSION_TIERS.map((tier) => ({
	label: MISSION_TIER_LABELS[tier],
	value: tier,
}));

const NOTHING_PICKED: ReadonlySet<string> = new Set();

function placesProblem(count: number): string | null {
	if (count === 0) {
		return "Pick where the mission plays.";
	}
	return count > MISSION_APPROVE_TARGETS_MAX
		? `Pick up to ${MISSION_APPROVE_TARGETS_MAX} places. "Everywhere" reaches every server at once.`
		: null;
}

export function ApproveDialog({
	detail,
	disabled,
}: {
	detail: MissionSubmissionDetail;
	disabled: boolean;
}) {
	const base = useId();
	const tierId = `${base}-tier`;
	const placesId = `${base}-places`;
	const [open, setOpen] = useState(false);
	const [tier, setTier] = useState<MissionTier>(detail.tier);
	const [picked, setPicked] = useState(NOTHING_PICKED);
	const form = useFormErrors();
	const targets = useMissionTargets(open);
	const propose = usePropose(detail.id, () => setOpen(false));
	const rows = targets.data ?? [];
	const reached = serversReached(rows, picked);
	const fixes = fixesOf(propose.error);

	const submit = () =>
		propose.mutate({
			targets: rows
				.filter((row) => picked.has(missionTargetKey(row.target)))
				.map((row) => row.target),
			tier,
			version: detail.version,
		});

	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger
				render={
					<Button className="w-full" disabled={disabled} variant="outline" />
				}
			>
				<MapPinIcon aria-hidden />
				Set where it plays
			</DialogTrigger>
			<DialogContent className="sm:max-w-lg">
				<form
					className="grid gap-4"
					noValidate
					onSubmit={form.onSubmit(submit, () => ({
						[placesId]: placesProblem(picked.size),
					}))}
				>
					<DialogHeader>
						<DialogTitle>Where should it play?</DialogTitle>
						<DialogDescription>
							Staff vote on your pick. If they accept it, version{" "}
							{detail.version} is saved to the mission pool of these places and
							servers play it from their next map change. Changing the pick
							clears the votes so far.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={tierId}>Difficulty</FieldLabel>
						<OptionSelect
							id={tierId}
							onValueChange={setTier}
							options={TIER_OPTIONS}
							value={tier}
						/>
					</Field>
					<fieldset
						className="grid min-w-0 gap-2 outline-none"
						id={placesId}
						tabIndex={-1}
					>
						<legend className="mb-2 font-medium text-sm">Where it plays</legend>
						<QueryState
							empty={
								<p className="text-muted-foreground text-sm">
									There are no servers to pick.
								</p>
							}
							error={firstLoadError(targets)}
							errorTitle="Couldn't load the servers"
							isEmpty={rows.length === 0}
							loading={targets.isPending}
							onRetry={targets.refetch}
							skeleton={<SkeletonList className="h-10 rounded-lg" count={4} />}
						>
							<TargetPicker
								onChange={(next) => {
									setPicked(next);
									form.clear(placesId);
								}}
								picked={picked}
								rows={rows}
							/>
						</QueryState>
						{form.error(placesId)}
						{picked.size > 0 ? (
							<p className="text-muted-foreground text-sm">
								Reaches {countLabel(reached.size, "server")}.
							</p>
						) : null}
						<WarningLines lines={warningsOn(detail.servers, reached)} />
					</fieldset>
					{fixes.length > 0 ? <ReviewChecks checks={fixes} /> : null}
					<DialogFooter>
						<Button
							onClick={() => setOpen(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={propose.isPending} type="submit">
							{propose.isPending ? <Spinner /> : null}
							Put to the vote
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
