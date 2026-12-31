"use client";

// Log a bug for a player, or edit one (/admin/bug-reports, #1363). A dialog
// on a computer, a drawer from the bottom on a phone (the Dialog default).
import {
	BUG_AREA_LABELS,
	BUG_AREAS,
	BUG_REPORT_CATEGORIES,
	BUG_REPORT_LIMITS,
	BUG_SEVERITIES,
	BUG_SEVERITY_LABELS,
	type BugArea,
	type BugReportCategory,
	type BugReportDetail,
	type BugReportSetStatus,
	type BugSeverity,
	parseBugIssue,
} from "@hype/contracts/bug-reports";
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
import { BugIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useId, useState } from "react";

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

import { bugReportHref } from "./bug-report-text";
import { useCreateBugReport, useUpdateBugReport } from "./use-bug-reports";

interface Draft {
	area: BugArea | "";
	category: BugReportCategory;
	issue: string;
	message: string;
	reporter: PickedPlayer | null;
	severity: BugSeverity | "";
	status: BugReportSetStatus;
	subject: string;
}

const EMPTY: Draft = {
	area: "",
	category: "Bug Report",
	issue: "",
	message: "",
	reporter: null,
	severity: "",
	status: "open",
	subject: "",
};

/** Legacy ticket status (0 Closed, 2 Support Reply) as the edit choice. */
export const statusOf = (status: number): BugReportSetStatus => {
	if (status === 0) {
		return "closed";
	}
	return status === 2 ? "waiting" : "open";
};

const draftOf = (b: BugReportDetail): Draft => ({
	area: b.area ?? "",
	category: BUG_REPORT_CATEGORIES.find((c) => c === b.category) ?? "Bug Report",
	issue: b.issue ? `#${b.issue.number}` : "",
	message: b.message,
	reporter: null,
	severity: b.severity ?? "",
	status: statusOf(b.status),
	subject: b.subject,
});

const NOT_SET = { label: "Not set", value: "" } as const;
const SEVERITY_CHOICES = [
	NOT_SET,
	...BUG_SEVERITIES.map((value) => ({
		label: BUG_SEVERITY_LABELS[value],
		value,
	})),
];
const AREA_CHOICES = [
	NOT_SET,
	...BUG_AREAS.map((value) => ({ label: BUG_AREA_LABELS[value], value })),
];
const CATEGORY_CHOICES = BUG_REPORT_CATEGORIES.map((value) => ({
	label: value,
	value,
}));
export const STATUS_CHOICES = [
	{ label: "Open", value: "open" },
	{ label: "Waiting on player", value: "waiting" },
	{ label: "Closed", value: "closed" },
] as const;

const ISSUE_HINT = "Use a number, #number or a titantf/titan issue link.";
const ISSUE_EMPTY = "Empty: none linked. New reports get one filed by itself.";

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
	ids: { issue: string; message: string; subject: string };
	children?: ReactNode;
}) {
	const id = useId();
	return (
		<div className="grid gap-4">
			<Field>
				<FieldLabel htmlFor={ids.subject}>Subject</FieldLabel>
				<Input
					id={ids.subject}
					maxLength={BUG_REPORT_LIMITS.subject}
					onChange={(e) => {
						set({ subject: e.target.value });
						form.clear(ids.subject);
					}}
					placeholder="What goes wrong, in a few words"
					required
					value={draft.subject}
					{...form.invalid(ids.subject)}
				/>
				{form.error(ids.subject)}
			</Field>
			<Field>
				<FieldLabel htmlFor={ids.message}>Description</FieldLabel>
				<Textarea
					id={ids.message}
					maxLength={BUG_REPORT_LIMITS.message}
					onChange={(e) => {
						set({ message: e.target.value });
						form.clear(ids.message);
					}}
					placeholder="Where it happens, the steps to see it, what should happen"
					required
					rows={5}
					value={draft.message}
					{...form.invalid(ids.message)}
				/>
				{form.error(ids.message)}
			</Field>
			<div className="grid gap-4 sm:grid-cols-3">
				<Field>
					<FieldLabel htmlFor={`${id}-category`}>Category</FieldLabel>
					<OptionSelect
						id={`${id}-category`}
						onValueChange={(category) => set({ category })}
						options={CATEGORY_CHOICES}
						value={draft.category}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor={`${id}-severity`}>Severity</FieldLabel>
					<OptionSelect
						id={`${id}-severity`}
						onValueChange={(severity) => set({ severity })}
						options={SEVERITY_CHOICES}
						value={draft.severity}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor={`${id}-area`}>Area</FieldLabel>
					<OptionSelect
						id={`${id}-area`}
						onValueChange={(area) => set({ area })}
						options={AREA_CHOICES}
						value={draft.area}
					/>
				</Field>
			</div>
			<Field>
				<FieldLabel htmlFor={ids.issue}>GitHub issue</FieldLabel>
				<Input
					autoComplete="off"
					id={ids.issue}
					maxLength={BUG_REPORT_LIMITS.issue}
					onChange={(e) => {
						set({ issue: e.target.value });
						form.clear(ids.issue);
					}}
					placeholder="#1234 or https://github.com/titantf/titan/issues/1234"
					value={draft.issue}
					{...form.invalid(ids.issue)}
				/>
				{form.error(ids.issue) ?? (
					<FieldDescription>{ISSUE_EMPTY}</FieldDescription>
				)}
			</Field>
			{children}
		</div>
	);
}

/** The form dialog of both editors, bug reports and player reports. */
export function EditorDialog({
	onCancel,
	onClose,
	title,
	description,
	busy,
	submitLabel,
	onSubmit,
	children,
}: {
	/** The button that drops what was typed. */
	onCancel: () => void;
	/** Closed any other way, which keeps it. */
	onClose: () => void;
	title: string;
	description: string;
	busy: boolean;
	submitLabel: string;
	onSubmit: (e: FormEvent<HTMLFormElement>) => void;
	children: ReactNode;
}) {
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent className="sm:max-w-2xl">
				<form className="grid gap-4" noValidate onSubmit={onSubmit}>
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						<DialogDescription>{description}</DialogDescription>
					</DialogHeader>
					{children}
					<DialogFooter>
						<Button onClick={onCancel} type="button" variant="outline">
							Cancel
						</Button>
						<Button busy={busy} type="submit">
							{submitLabel}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** Ids of the checked fields, and the shared checks of both forms. */
function useDraftForm(startOf: () => Draft, record?: number) {
	const id = useId();
	const ids = {
		issue: `${id}-issue`,
		message: `${id}-message`,
		reporter: `${id}-reporter`,
		subject: `${id}-subject`,
	};
	const { clearDraft, draft, setDraft, start } = useRecordDraft(
		"staff-bug-report",
		record,
		startOf
	);
	const form = useFormErrors();
	const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
	const issueError = () =>
		draft.issue.trim() && parseBugIssue(draft.issue) === null
			? ISSUE_HINT
			: null;
	return { clearDraft, draft, form, ids, issueError, set, start };
}

function AddBugReport({ onClose }: { onClose: () => void }) {
	const router = useRouter();
	const { clearDraft, draft, form, ids, issueError, set } = useDraftForm(
		() => EMPTY
	);
	const create = useCreateBugReport((created) => {
		clearDraft();
		onClose();
		toast.success(`Bug report #${created.number} logged.`);
		router.push(bugReportHref(created.number));
	});
	const send = () => {
		if (!draft.reporter) {
			return;
		}
		create.mutate({
			area: draft.area || null,
			category: draft.category,
			issue: draft.issue,
			message: draft.message,
			reporterId: draft.reporter.id,
			severity: draft.severity || null,
			subject: draft.subject,
		});
	};
	return (
		<EditorDialog
			busy={create.isPending}
			description="For a bug a player told staff about. It is filed as if they had sent it, so replies reach them, and goes to the staff log."
			onCancel={() => {
				clearDraft();
				onClose();
			}}
			onClose={onClose}
			onSubmit={form.onSubmit(send, () => ({
				[ids.issue]: issueError(),
				[ids.reporter]: draft.reporter
					? null
					: "Pick the player who reported it.",
			}))}
			submitLabel={create.isPending ? "Logging…" : "Log bug"}
			title="Log a bug"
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
			<Fields draft={draft} form={form} ids={ids} set={set} />
		</EditorDialog>
	);
}

/** "Log a bug": staff file one for a player, then open it. */
export function AddBugReportButton() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button onClick={() => setOpen(true)}>
				<BugIcon /> Log a bug
			</Button>
			{open ? <AddBugReport onClose={() => setOpen(false)} /> : null}
		</>
	);
}

/** What an edit can change. */
const bodyOf = (d: Draft) => ({
	area: d.area || null,
	category: d.category,
	issue: d.issue,
	message: d.message,
	severity: d.severity || null,
	status: d.status,
	subject: d.subject,
});

function EditBugReport({
	onClose,
	report,
	seen,
}: {
	onClose: () => void;
	report: BugReportDetail;
	seen: number | undefined;
}) {
	const router = useRouter();
	const { clearDraft, draft, form, ids, issueError, set, start } = useDraftForm(
		() => draftOf(report),
		report.number
	);
	const drop = () => {
		clearDraft();
		onClose();
	};
	const update = useUpdateBugReport(report.number, () => {
		drop();
		toast.success("Bug report saved.");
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
			onSubmit={form.onSubmit(send, () => ({ [ids.issue]: issueError() }))}
			submitLabel={update.isPending ? "Saving…" : "Save"}
			title={`Edit bug report #${report.number}`}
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

/** "Edit": every field but the reporter, and the status. */
export function EditBugReportButton({
	report,
	seen,
}: {
	report: BugReportDetail;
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
				<EditBugReport
					onClose={() => setOpen(false)}
					report={report}
					seen={seen}
				/>
			) : null}
		</>
	);
}
