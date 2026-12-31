"use client";

// Log a report for a player, or edit one (/admin/reports, #1629). A dialog on
// a computer, a drawer from the bottom on a phone (the Dialog default).
import {
	REPORT_CATEGORIES,
	REPORT_LIMITS,
	type ReportCategory,
	type ReportDetail,
} from "@hype/contracts/admin-reports";
import type { BugReportSetStatus } from "@hype/contracts/bug-reports";
import { ticketCategoryLabel } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Textarea } from "@hype/ui/components/textarea";
import { FlagIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useState } from "react";

import {
	EditorDialog,
	STATUS_CHOICES,
	statusOf,
} from "@/components/admin/bug-reports/bug-report-editor";
import { FilterChips } from "@/components/admin/kit/controls";
import {
	type PickedPlayer,
	PlayerField,
} from "@/components/admin/pickers/player-field";
import { isNewAnswer } from "@/components/support/close-ticket";
import { type FormErrors, useFormErrors } from "@/hooks/use-form-errors";
import { useRecordDraft } from "@/hooks/use-record-draft";
import { changedFields } from "@/lib/changed-fields";
import { toast } from "@/lib/toast";

import { reportHref } from "./report-text";
import { useCreateReport, useUpdateReport } from "./use-reports";

interface Draft {
	category: ReportCategory;
	message: string;
	/** In-game name of the reported player (new reports only). */
	player: string;
	reporter: PickedPlayer | null;
	status: BugReportSetStatus;
	subject: string;
}

const EMPTY: Draft = {
	category: "Player Report",
	message: "",
	player: "",
	reporter: null,
	status: "open",
	subject: "",
};

const draftOf = (r: ReportDetail): Draft => ({
	category: REPORT_CATEGORIES.find((c) => c === r.category) ?? "Player Report",
	message: r.message,
	player: "",
	reporter: null,
	status: statusOf(r.status),
	subject: r.subject,
});

const CATEGORY_CHOICES = REPORT_CATEGORIES.map((value) => ({
	label: ticketCategoryLabel(value),
	value,
}));

function Fields({
	draft,
	set,
	form,
	ids,
	children,
}: {
	draft: Draft;
	set: (patch: Partial<Draft>) => void;
	form: FormErrors;
	ids: { message: string; subject: string };
	children?: ReactNode;
}) {
	const id = useId();
	return (
		<div className="grid gap-4">
			<Field>
				<FieldLabel htmlFor={ids.subject}>Subject</FieldLabel>
				<Input
					id={ids.subject}
					maxLength={REPORT_LIMITS.subject}
					onChange={(e) => {
						set({ subject: e.target.value });
						form.clear(ids.subject);
					}}
					placeholder="What was reported, in a few words"
					required
					value={draft.subject}
					{...form.invalid(ids.subject)}
				/>
				{form.error(ids.subject)}
			</Field>
			<Field>
				<FieldLabel htmlFor={ids.message}>What happened</FieldLabel>
				<Textarea
					id={ids.message}
					maxLength={REPORT_LIMITS.message}
					onChange={(e) => {
						set({ message: e.target.value });
						form.clear(ids.message);
					}}
					placeholder="When and where it happened, and links to proof"
					required
					rows={5}
					value={draft.message}
					{...form.invalid(ids.message)}
				/>
				{form.error(ids.message)}
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-category`}>Category</FieldLabel>
				<OptionSelect
					id={`${id}-category`}
					onValueChange={(category) => set({ category })}
					options={CATEGORY_CHOICES}
					value={draft.category}
				/>
			</Field>
			{children}
		</div>
	);
}

/** Ids of the checked fields, and the draft of either form. */
function useDraftForm(startOf: () => Draft, record?: number) {
	const id = useId();
	const ids = {
		message: `${id}-message`,
		player: `${id}-player`,
		reporter: `${id}-reporter`,
		subject: `${id}-subject`,
	};
	const { clearDraft, draft, setDraft, start } = useRecordDraft(
		"staff-report",
		record,
		startOf
	);
	const form = useFormErrors();
	const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
	return { clearDraft, draft, form, ids, set, start };
}

function AddReport({ onClose }: { onClose: () => void }) {
	const router = useRouter();
	const { clearDraft, draft, form, ids, set } = useDraftForm(() => EMPTY);
	const create = useCreateReport((created) => {
		clearDraft();
		onClose();
		toast.success(`Report #${created.number} logged.`);
		router.push(reportHref(created.number));
	});
	const send = () => {
		if (!draft.reporter) {
			return;
		}
		create.mutate({
			category: draft.category,
			message: draft.message,
			player: draft.player,
			reporterId: draft.reporter.id,
			subject: draft.subject,
		});
	};
	return (
		<EditorDialog
			busy={create.isPending}
			description="For something a player told staff about. It is filed as if they had sent it, so replies reach them, and goes to the staff log."
			onCancel={() => {
				clearDraft();
				onClose();
			}}
			onClose={onClose}
			onSubmit={form.onSubmit(send, () => ({
				[ids.reporter]: draft.reporter
					? null
					: "Pick the player who reported it.",
			}))}
			submitLabel={create.isPending ? "Logging…" : "Log report"}
			title="Log a report"
		>
			<div className="space-y-1.5" id={ids.reporter} tabIndex={-1}>
				<PlayerField
					balances={false}
					label="Reported by"
					onChange={(reporter) => {
						set({ reporter });
						form.clear(ids.reporter);
					}}
					value={draft.reporter}
				/>
				{form.error(ids.reporter)}
			</div>
			<Fields draft={draft} form={form} ids={ids} set={set}>
				<Field>
					<FieldLabel htmlFor={ids.player}>Reported player</FieldLabel>
					<Input
						autoComplete="off"
						id={ids.player}
						maxLength={REPORT_LIMITS.player}
						onChange={(e) => set({ player: e.target.value })}
						placeholder="Their in-game name"
						value={draft.player}
					/>
					<FieldDescription>
						Leave it empty when it is not about one player.
					</FieldDescription>
				</Field>
			</Fields>
		</EditorDialog>
	);
}

/** "Log a report": staff file one for a player, then open it. */
export function AddReportButton() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button onClick={() => setOpen(true)}>
				<FlagIcon /> Log a report
			</Button>
			{open ? <AddReport onClose={() => setOpen(false)} /> : null}
		</>
	);
}

/** What an edit can change. */
const bodyOf = (d: Draft) => ({
	category: d.category,
	message: d.message,
	status: d.status,
	subject: d.subject,
});

function EditReport({
	onClose,
	report,
	seen,
}: {
	onClose: () => void;
	report: ReportDetail;
	seen: number | undefined;
}) {
	const router = useRouter();
	const { clearDraft, draft, form, ids, set, start } = useDraftForm(
		() => draftOf(report),
		report.number
	);
	const drop = () => {
		clearDraft();
		onClose();
	};
	const update = useUpdateReport(report.number, () => {
		drop();
		toast.success("Report saved.");
		// The conversation under it shows the new status.
		router.refresh();
	});
	const send = () => {
		// Only what this form changed: others may save while it is open, and
		// "Open" would also turn a player's reply into Open.
		const changed = changedFields(bodyOf(draft), bodyOf(start));
		if (Object.keys(changed).length === 0) {
			drop();
			return;
		}
		update.mutate(
			changed.status === "closed" ? { ...changed, seen } : changed,
			{
				onError: (error) => {
					if (isNewAnswer(error)) {
						// Out of the way of the new answer; the draft stays.
						onClose();
						router.refresh();
					}
				},
			}
		);
	};
	return (
		<EditorDialog
			busy={update.isPending}
			description="Changes go to the staff log. Closing tells the player."
			onCancel={drop}
			onClose={onClose}
			onSubmit={form.onSubmit(send)}
			submitLabel={update.isPending ? "Saving…" : "Save"}
			title={`Edit report #${report.number}`}
		>
			<Fields draft={draft} form={form} ids={ids} set={set}>
				<Field>
					<p className="font-medium text-sm">Status</p>
					<FilterChips
						label="Status"
						onChange={(status) => set({ status })}
						options={STATUS_CHOICES}
						value={draft.status}
					/>
				</Field>
			</Fields>
		</EditorDialog>
	);
}

/** "Edit": subject, text, category and status. */
export function EditReportButton({
	report,
	seen,
}: {
	report: ReportDetail;
	/** The player's answers on the page (`answersSeen`). */
	seen?: number | undefined;
}) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button
				className="pointer-coarse:h-11 max-sm:h-11"
				onClick={() => setOpen(true)}
				variant="secondary"
			>
				Edit
			</Button>
			{open ? (
				<EditReport
					onClose={() => setOpen(false)}
					report={report}
					seen={seen}
				/>
			) : null}
		</>
	);
}
