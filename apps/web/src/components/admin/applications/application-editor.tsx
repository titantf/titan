"use client";

// Add a staff application on an applicant's behalf, or edit one
// (/admin/applications, #1363). A dialog on a computer, a drawer from the
// bottom on a phone (the Dialog default).
import type {
	ApplicationDetail,
	ApplicationStatus,
} from "@hype/contracts/admin-applications";
import { APPLICATION_TEXT_MAX } from "@hype/contracts/application-text";
import {
	isCandidatePosition,
	PITCH_MAX,
	type StaffPosition,
} from "@hype/contracts/staff-positions";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "@hype/ui/components/field";
import { Textarea } from "@hype/ui/components/textarea";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useId, useState } from "react";

import { FilterChips } from "@/components/admin/kit/controls";
import {
	type PickedPlayer,
	PlayerField,
} from "@/components/admin/pickers/player-field";
import { useRecordDraft } from "@/hooks/use-record-draft";
import { toast } from "@/lib/toast";

import {
	applicationEdits,
	type EditDraft,
	isUndecided,
	ROLE_OPTIONS,
	STATUS_OPTIONS,
} from "./application-text";
import { useCreateApplication, useUpdateApplication } from "./use-applications";

const POSITION_OPTIONS = ROLE_OPTIONS.filter(
	(o): o is { label: string; value: StaffPosition } => o.value !== "all"
);
const STATUS_CHOICES = STATUS_OPTIONS.filter(
	(o): o is { label: string; value: ApplicationStatus } => o.value !== "all"
);

function EditorDialog({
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
	onSubmit: () => void;
	children: ReactNode;
}) {
	const submit = (e: FormEvent) => {
		e.preventDefault();
		onSubmit();
	};
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent className="sm:max-w-lg">
				<form className="grid min-w-0 gap-4" onSubmit={submit}>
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

function Choice<T extends string>({
	label,
	value,
	options,
	onChange,
	hint,
}: {
	label: string;
	value: T;
	options: readonly { label: string; value: T }[];
	onChange: (value: T) => void;
	hint?: string;
}) {
	return (
		<Field className="min-w-0">
			<p className="font-medium text-sm">{label}</p>
			<FilterChips
				label={label}
				onChange={onChange}
				options={options}
				value={value}
			/>
			{hint ? <FieldDescription>{hint}</FieldDescription> : null}
		</Field>
	);
}

interface NewDraft {
	message: string;
	player: PickedPlayer | null;
	position: StaffPosition;
	status: ApplicationStatus;
}

const EMPTY: NewDraft = {
	message: "",
	player: null,
	position: "moderator",
	status: "new",
};

function AddApplication({ onClose }: { onClose: () => void }) {
	const id = useId();
	const router = useRouter();
	const { clearDraft, draft, setDraft } = useRecordDraft(
		"staff-application",
		undefined,
		() => EMPTY
	);
	const [missing, setMissing] = useState(false);
	const set = (patch: Partial<NewDraft>) =>
		setDraft((d) => ({ ...d, ...patch }));
	const drop = () => {
		clearDraft();
		onClose();
	};
	const create = useCreateApplication((created) => {
		drop();
		toast.success(
			"Application added. The applicant can follow it under Tickets."
		);
		router.push(`/admin/applications/${created.id}` as Route);
	});
	return (
		<EditorDialog
			busy={create.isPending}
			description="For a player who applied outside the website. Logged in the staff log."
			onCancel={drop}
			onClose={onClose}
			onSubmit={() => {
				const { player, ...body } = draft;
				if (player) {
					create.mutate({ ...body, steamId: player.steamId });
				} else {
					setMissing(true);
				}
			}}
			submitLabel={create.isPending ? "Adding…" : "Add application"}
			title="Add an application"
		>
			<Field>
				<PlayerField
					balances={false}
					label="Applicant"
					onChange={(player) => {
						set({ player });
						setMissing(false);
					}}
					value={draft.player}
				/>
				{missing ? <FieldError>Choose the applicant.</FieldError> : null}
				<FieldDescription>
					They can follow it under Tickets, as if they had applied.
				</FieldDescription>
			</Field>
			<Choice
				label="Role"
				onChange={(position) => set({ position })}
				options={POSITION_OPTIONS}
				value={draft.position}
			/>
			<Choice
				label="Status"
				onChange={(status) => set({ status })}
				options={STATUS_CHOICES}
				value={draft.status}
			/>
			<Field>
				<FieldLabel htmlFor={`${id}-message`}>Application</FieldLabel>
				<Textarea
					id={`${id}-message`}
					maxLength={APPLICATION_TEXT_MAX}
					onChange={(e) => set({ message: e.target.value })}
					placeholder="What they applied with"
					required
					rows={5}
					value={draft.message}
				/>
			</Field>
		</EditorDialog>
	);
}

/** "Add application": staff record one for an applicant, then open it. */
export function AddApplicationButton() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button
				className="pointer-coarse:h-11 max-sm:h-11"
				onClick={() => setOpen(true)}
			>
				Add application
			</Button>
			{open ? <AddApplication onClose={() => setOpen(false)} /> : null}
		</>
	);
}

const draftOf = (a: ApplicationDetail): EditDraft => ({
	listed: a.listed,
	pitch: a.pitch,
	position: a.position,
	status: a.status,
});

function EditApplication({
	application,
	onClose,
}: {
	application: ApplicationDetail;
	onClose: () => void;
}) {
	const id = useId();
	const router = useRouter();
	const { clearDraft, draft, setDraft, start } = useRecordDraft(
		"staff-application",
		application.id,
		() => draftOf(application)
	);
	// As the window opened: the page behind it loads again while it is open.
	const [wasUndecided] = useState(() => isUndecided(application));
	const set = (patch: Partial<EditDraft>) =>
		setDraft((d) => ({ ...d, ...patch }));
	const drop = () => {
		clearDraft();
		onClose();
	};
	const update = useUpdateApplication(application.id, () => {
		drop();
		toast.success("Application saved.");
		// The conversation below it can close, reopen or change category.
		router.refresh();
	});
	const candidacy = isCandidatePosition(draft.position);
	const save = () => {
		const body = applicationEdits(draft, start, wasUndecided);
		if (Object.keys(body).length === 0) {
			drop();
			return;
		}
		update.mutate(body);
	};
	return (
		<EditorDialog
			busy={update.isPending}
			description="Changes are logged in the staff log. Accepting records the decision; the staff role is given after it, on this page."
			onCancel={drop}
			onClose={onClose}
			onSubmit={save}
			submitLabel={update.isPending ? "Saving…" : "Save"}
			title="Edit application"
		>
			<Choice
				label="Status"
				onChange={(status) => set({ status })}
				options={STATUS_CHOICES}
				value={draft.status}
			/>
			<Choice
				hint="Changes the category of its conversation too."
				label="Role"
				onChange={(position) => set({ position })}
				options={POSITION_OPTIONS}
				value={draft.position}
			/>
			{candidacy ? (
				<>
					<Field>
						<FieldLabel htmlFor={`${id}-pitch`}>Public pitch</FieldLabel>
						<Textarea
							id={`${id}-pitch`}
							maxLength={PITCH_MAX}
							onChange={(e) => set({ pitch: e.target.value })}
							rows={3}
							value={draft.pitch}
						/>
					</Field>
					<Field orientation="horizontal">
						<Checkbox
							checked={draft.listed}
							id={`${id}-listed`}
							onCheckedChange={(checked) => set({ listed: checked === true })}
						/>
						<FieldLabel htmlFor={`${id}-listed`}>
							Listed for player support (/apply/candidates)
						</FieldLabel>
					</Field>
				</>
			) : null}
		</EditorDialog>
	);
}

/** "Edit": status, role, and the public pitch and listing of a candidacy. */
export function EditApplicationButton({
	application,
}: {
	application: ApplicationDetail;
}) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button onClick={() => setOpen(true)} variant="secondary">
				Edit
			</Button>
			{open ? (
				<EditApplication
					application={application}
					onClose={() => setOpen(false)}
				/>
			) : null}
		</>
	);
}
