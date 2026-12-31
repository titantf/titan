"use client";

import {
	CONTEST_LIMITS,
	CONTEST_PRIZE,
	CONTEST_TYPE_LABEL,
	CONTEST_TYPES,
} from "@hype/contracts/art-contests";
import type {
	Contest,
	ContestInput,
} from "@hype/contracts/art-contests-schemas";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Textarea } from "@hype/ui/components/textarea";
import { useId } from "react";

import { ZonedDateTimeField } from "@/components/admin/news/utc-field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useRecordDraft } from "@/hooks/use-record-draft";

import {
	contestDraftErrors,
	contestDraftOf,
	contestInputOf,
	daysAfter,
} from "./draft";

const TYPE_OPTIONS = CONTEST_TYPES.map((type) => ({
	label: CONTEST_TYPE_LABEL[type],
	value: type,
}));

/** What the form can still change, under its title. */
function formNote(contest: Contest | undefined): string {
	if (!contest) {
		return "Everyone sees the contest as soon as you save it.";
	}
	return contest.phase === "voting"
		? "Voting has started, so only the texts and the end can still change."
		: "Players see the change at once.";
}

/**
 * Set up an art contest, or change `contest` (/admin/contests, #404). A
 * dialog on a computer, a drawer on a phone. Mount it when it opens: the
 * fields start from `contest` once.
 */
export function ContestForm({
	busy,
	contest,
	onClose,
	onSave,
}: {
	busy: boolean;
	contest?: Contest;
	onClose: () => void;
	/** `saved` drops the draft. */
	onSave: (input: ContestInput, saved: () => void) => void;
}) {
	const id = useId();
	const ids = {
		description: `${id}-description`,
		submissionsStartAt: `${id}-opens`,
		title: `${id}-title`,
		type: `${id}-type`,
		votingEndsAt: `${id}-ends`,
		votingStartsAt: `${id}-voting`,
	};
	const { clearDraft, draft, setDraft } = useRecordDraft(
		"staff-contest",
		contest?.id,
		() => contestDraftOf(contest)
	);
	const form = useFormErrors();
	const voting = contest?.phase === "voting";
	const entered = contest !== undefined && contest.entries > 0;
	const set = (field: keyof typeof ids, value: string) => {
		setDraft((old) => ({ ...old, [field]: value }));
		form.clear(ids[field]);
	};
	const send = () => {
		const input = contestInputOf(draft, contest);
		if (input) {
			onSave(input, clearDraft);
		}
	};
	const checks = () => {
		const errors = contestDraftErrors(draft, contest);
		return {
			[ids.description]: errors.description,
			[ids.title]: errors.title,
			[ids.votingEndsAt]: errors.votingEndsAt,
			[ids.votingStartsAt]: errors.votingStartsAt,
		};
	};
	const date = (
		field: "submissionsStartAt" | "votingEndsAt" | "votingStartsAt"
	) => ({
		error: form.error(ids[field]),
		id: ids[field],
		invalid: form.invalid(ids[field]),
		onChange: (value: string) => set(field, value),
		value: draft[field],
		zone: draft.zone,
	});
	/** Fills in `field`: `days` after the date before it. */
	const after = (
		field: "votingEndsAt" | "votingStartsAt",
		label: string,
		days: number
	) => {
		const ends = field === "votingEndsAt";
		const from = ends ? draft.votingStartsAt : draft.submissionsStartAt;
		return {
			hint: `${label} after ${ends ? "voting starts" : "pictures open"}`,
			label,
			value: () => daysAfter(from, days) || draft[field],
		};
	};
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent className="sm:max-w-2xl">
				<form
					className="grid gap-4"
					noValidate
					onSubmit={form.onSubmit(send, checks)}
				>
					<DialogHeader>
						<DialogTitle>
							{contest ? `Edit ${contest.title}` : "New art contest"}
						</DialogTitle>
						<DialogDescription>{formNote(contest)}</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={ids.type}>Type</FieldLabel>
						<OptionSelect
							disabled={voting || entered}
							id={ids.type}
							onValueChange={(type) => set("type", type)}
							options={TYPE_OPTIONS}
							value={draft.type}
						/>
						<FieldDescription>
							{entered
								? "Players sent in pictures for this type, so it stays."
								: CONTEST_PRIZE[draft.type]}
						</FieldDescription>
					</Field>
					<Field>
						<FieldLabel htmlFor={ids.title}>Title</FieldLabel>
						<Input
							autoComplete="off"
							id={ids.title}
							maxLength={CONTEST_LIMITS.title}
							onChange={(e) => set("title", e.target.value)}
							required
							value={draft.title}
							{...form.invalid(ids.title)}
						/>
						{form.error(ids.title)}
					</Field>
					<Field>
						<FieldLabel htmlFor={ids.description}>Description</FieldLabel>
						<Textarea
							id={ids.description}
							maxLength={CONTEST_LIMITS.description}
							onChange={(e) => set("description", e.target.value)}
							required
							rows={3}
							value={draft.description}
							{...form.invalid(ids.description)}
						/>
						{form.error(ids.description) ?? (
							<FieldDescription>
								What to draw. Players already see the picture size and the
								dates.
							</FieldDescription>
						)}
					</Field>
					{voting ? null : (
						<div className="grid gap-4 sm:grid-cols-2">
							<ZonedDateTimeField
								{...date("submissionsStartAt")}
								label="Pictures open"
								quick={[]}
							/>
							<ZonedDateTimeField
								{...date("votingStartsAt")}
								label="Pictures close, voting starts"
								quick={[
									after("votingStartsAt", "2 weeks", 14),
									after("votingStartsAt", "3 weeks", 21),
								]}
							/>
						</div>
					)}
					<ZonedDateTimeField
						{...date("votingEndsAt")}
						label="Voting ends"
						quick={[
							after("votingEndsAt", "3 days", 3),
							after("votingEndsAt", "1 week", 7),
						]}
					/>
					<DialogFooter>
						<Button
							className="h-10 px-4"
							onClick={() => {
								clearDraft();
								onClose();
							}}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={busy} className="h-10 px-4" type="submit">
							{busy ? "Saving…" : "Save"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
