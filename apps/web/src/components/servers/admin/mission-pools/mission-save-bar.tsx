"use client";

import type { MissionPoolContent } from "@hype/contracts/staff-mission-pools";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { RotateCcwIcon, SaveIcon } from "lucide-react";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { countLabel } from "@/lib/format";

import { MissionWarnings } from "./mission-warnings";
import type { MissionDraftState } from "./use-mission-draft";

const FIELD_NAMES: Record<keyof MissionPoolContent, string> = {
	description: "note",
	entries: "missions",
	name: "name",
};

/** What the check found, before the save goes on. */
function CheckDialog({ edit }: { edit: MissionDraftState }) {
	const { answer } = edit;
	return (
		<ConfirmDialog
			body={
				answer && answer.warnings.length > 0 ? (
					<MissionWarnings warnings={answer.warnings} />
				) : null
			}
			confirmLabel="Save anyway"
			description={
				answer?.error
					? `${answer.error} You can go back, or save without the check.`
					: "Your changes do this on the servers that have the pool. Go back to fix it, or save it as it is."
			}
			onConfirm={edit.saveAnyway}
			onOpenChange={(open) => (open ? undefined : edit.closeAnswer())}
			open={answer?.open ?? false}
			title={
				answer?.error
					? "Could not check the missions"
					: countLabel(answer?.warnings.length ?? 0, "warning")
			}
		/>
	);
}

/** Above the tab bar on a phone: what is not saved yet, Discard and Save. */
function Bar({ edit }: { edit: MissionDraftState }) {
	const names = edit.changed.map((field) => FIELD_NAMES[field]).join(", ");
	const problem = edit.outdated
		? "Somebody else saved this pool. Discard your changes to load the new version, then make them again."
		: edit.problem;
	return (
		<div className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 pb-3 md:bottom-0">
			<div className="flex flex-col gap-3 rounded-xl bg-popover/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
				<p
					aria-live="polite"
					className={
						problem
							? "min-w-0 text-sm text-warning"
							: "min-w-0 text-muted-foreground text-sm"
					}
					role="status"
				>
					{problem ??
						(edit.checking
							? "Checking the missions on your servers."
							: `Not saved yet: ${names}.`)}
				</p>
				<div className="flex shrink-0 gap-2">
					<Button disabled={edit.busy} onClick={edit.discard} variant="outline">
						<RotateCcwIcon />
						Discard
					</Button>
					<Button
						className="flex-1 sm:flex-none"
						disabled={edit.busy || problem !== null}
						onClick={edit.save}
					>
						{edit.busy ? <Spinner /> : <SaveIcon />}
						Save changes
					</Button>
				</div>
			</div>
		</div>
	);
}

/** Save and Discard, with the warnings that come before a save. */
export function MissionSaveBar({ edit }: { edit: MissionDraftState }) {
	return (
		<>
			{edit.dirty ? <Bar edit={edit} /> : null}
			<CheckDialog edit={edit} />
		</>
	);
}
