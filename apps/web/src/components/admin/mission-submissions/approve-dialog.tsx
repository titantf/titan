"use client";

// "Accept" on a mission sent in (titantf/titan#1490): an admin picks the
// places it plays and its difficulty. What would go wrong on those servers
// shows before the mission is saved to their pools.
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
import { CheckIcon } from "lucide-react";
import { useId, useState } from "react";

import { fixesOf } from "@/components/mvm/mission-review-text";
import { ReviewChecks } from "@/components/mvm/review-checks";
import { QueryState, SkeletonList } from "@/components/site/query-state";
import { useFormErrors } from "@/hooks/use-form-errors";
import { countLabel } from "@/lib/format";

import { useApprove, useMissionTargets } from "./submission-queries";
import { type PoolResult, serversReached, warningsOn } from "./submission-text";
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
	onDone,
}: {
	detail: MissionSubmissionDetail;
	disabled: boolean;
	onDone: (result: PoolResult) => void;
}) {
	const base = useId();
	const tierId = `${base}-tier`;
	const placesId = `${base}-places`;
	const [open, setOpen] = useState(false);
	const [tier, setTier] = useState<MissionTier>(detail.tier);
	const [picked, setPicked] = useState(NOTHING_PICKED);
	const form = useFormErrors();
	const targets = useMissionTargets(open);
	const approve = useApprove(detail.id, (result) => {
		setOpen(false);
		onDone(result);
	});
	const rows = targets.data ?? [];
	const reached = serversReached(rows, picked);
	const fixes = fixesOf(approve.error);

	const submit = () =>
		approve.mutate({
			targets: rows
				.filter((row) => picked.has(missionTargetKey(row.target)))
				.map((row) => row.target),
			tier,
			version: detail.version,
		});

	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button className="w-full" disabled={disabled} />}>
				<CheckIcon aria-hidden />
				Accept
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
						<DialogTitle>Accept this mission?</DialogTitle>
						<DialogDescription>
							Version {detail.version} is saved to the mission pool of the
							places you pick. Servers play it from their next map change.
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
							error={targets.error}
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
						<Button disabled={approve.isPending} type="submit">
							{approve.isPending ? <Spinner /> : null}
							Accept mission
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
