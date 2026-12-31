"use client";

// Add a ban appeal on a player's behalf, or edit one (/admin/ban-appeals,
// #1629). A dialog on a computer, a drawer from the bottom on a phone (the
// Dialog default).
import type { AdminBanAppealDetail } from "@hype/contracts/admin-ban-appeals";
import {
	BAN_APPEAL_STATUS_TEXT,
	BAN_APPEAL_TEXT_MAX,
	BAN_APPEAL_TEXT_MIN,
	OPEN_BAN_APPEAL_STATUSES,
} from "@hype/contracts/ban-appeal";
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
import { Textarea } from "@hype/ui/components/textarea";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useState } from "react";

import { FilterChips } from "@/components/admin/kit/controls";
import {
	type PickedPlayer,
	PlayerField,
} from "@/components/admin/pickers/player-field";
import { type FormErrors, useFormErrors } from "@/hooks/use-form-errors";
import { useRecordDraft } from "@/hooks/use-record-draft";
import { toast } from "@/lib/toast";

import { type AppealEdit, editsOf } from "./ban-appeal-edit";
import { useCreateBanAppeal, useUpdateBanAppeal } from "./use-ban-appeals";

const OPEN_OPTIONS = OPEN_BAN_APPEAL_STATUSES.map((value) => ({
	label: BAN_APPEAL_STATUS_TEXT[value],
	value,
}));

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
	onSubmit: ReturnType<FormErrors["onSubmit"]>;
	children: ReactNode;
}) {
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent className="sm:max-w-lg">
				<form className="grid min-w-0 gap-4" noValidate onSubmit={onSubmit}>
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

/** The appeal's text; `form` checks its length on submit. */
function MessageField({
	form,
	id,
	onChange,
	value,
}: {
	form: FormErrors;
	id: string;
	onChange: (value: string) => void;
	value: string;
}) {
	return (
		<Field>
			<FieldLabel htmlFor={id}>Appeal</FieldLabel>
			<Textarea
				id={id}
				maxLength={BAN_APPEAL_TEXT_MAX}
				onChange={(e) => {
					onChange(e.target.value);
					form.clear(id);
				}}
				placeholder="What the player wrote"
				rows={6}
				value={value}
				{...form.invalid(id)}
			/>
			{form.error(id)}
		</Field>
	);
}

const messageProblem = (message: string) =>
	message.trim().length < BAN_APPEAL_TEXT_MIN
		? `Use at least ${BAN_APPEAL_TEXT_MIN} characters.`
		: null;

interface NewAppeal {
	message: string;
	player: PickedPlayer | null;
}

function AddBanAppeal({ onClose }: { onClose: () => void }) {
	const id = useId();
	const router = useRouter();
	const { clearDraft, draft, setDraft } = useRecordDraft<NewAppeal>(
		"staff-ban-appeal",
		undefined,
		() => ({ message: "", player: null })
	);
	const { message, player } = draft;
	const form = useFormErrors();
	const who = `${id}-player`;
	const text = `${id}-message`;
	const drop = () => {
		clearDraft();
		onClose();
	};
	const create = useCreateBanAppeal((created) => {
		drop();
		toast.success("Appeal added.");
		router.push(`/admin/ban-appeals/${created.number}` as Route);
	});
	return (
		<EditorDialog
			busy={create.isPending}
			description="For a banned player who wrote to staff outside the website. The player sees it on their ban page."
			onCancel={drop}
			onClose={onClose}
			onSubmit={form.onSubmit(
				() => {
					if (player) {
						create.mutate({
							message: message.trim(),
							steamId: player.steamId,
						});
					}
				},
				() => ({
					[text]: messageProblem(message),
					[who]: player ? null : "Choose the player.",
				})
			)}
			submitLabel={create.isPending ? "Adding…" : "Add appeal"}
			title="Add a ban appeal"
		>
			<div className="space-y-1.5" id={who} tabIndex={-1}>
				<PlayerField
					balances={false}
					onChange={(picked) => {
						setDraft((d) => ({ ...d, player: picked }));
						form.clear(who);
					}}
					value={player}
				/>
				{form.error(who)}
			</div>
			<MessageField
				form={form}
				id={text}
				onChange={(next) => setDraft((d) => ({ ...d, message: next }))}
				value={message}
			/>
		</EditorDialog>
	);
}

/** "Add appeal": for one a player sent somewhere else; opens it after. */
export function AddBanAppealButton() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button onClick={() => setOpen(true)}>Add appeal</Button>
			{open ? <AddBanAppeal onClose={() => setOpen(false)} /> : null}
		</>
	);
}

function EditBanAppeal({
	appeal,
	onClose,
}: {
	appeal: AdminBanAppealDetail;
	onClose: () => void;
}) {
	const text = `${useId()}-message`;
	const { clearDraft, draft, setDraft, start } = useRecordDraft<AppealEdit>(
		"staff-ban-appeal",
		appeal.number,
		() => ({
			message: appeal.message,
			status: appeal.status === "new" ? "new" : "reviewing",
		})
	);
	const { message, status } = draft;
	const form = useFormErrors();
	const byStaff = appeal.addedBy !== null;
	const drop = () => {
		clearDraft();
		onClose();
	};
	const update = useUpdateBanAppeal(appeal.number, () => {
		drop();
		toast.success("Appeal saved.");
	});
	const save = () => {
		const edits = editsOf(start, draft, byStaff);
		if (Object.keys(edits).length === 0) {
			drop();
			return;
		}
		update.mutate(edits);
	};
	return (
		<EditorDialog
			busy={update.isPending}
			description="Changes are logged in the staff log."
			onCancel={drop}
			onClose={onClose}
			onSubmit={form.onSubmit(save, () => ({
				[text]: byStaff ? messageProblem(message) : null,
			}))}
			submitLabel={update.isPending ? "Saving…" : "Save"}
			title={`Edit appeal #${appeal.number}`}
		>
			<Field className="min-w-0">
				<p className="font-medium text-sm">Status</p>
				<FilterChips
					label="Status"
					onChange={(next) => setDraft((d) => ({ ...d, status: next }))}
					options={OPEN_OPTIONS}
					value={status}
				/>
			</Field>
			{byStaff ? (
				<MessageField
					form={form}
					id={text}
					onChange={(next) => setDraft((d) => ({ ...d, message: next }))}
					value={message}
				/>
			) : null}
		</EditorDialog>
	);
}

/**
 * "Edit" on an open appeal: new or reviewing, and the text of one staff added
 * (a player's own words stay as they wrote them).
 */
export function EditBanAppealButton({
	appeal,
}: {
	appeal: AdminBanAppealDetail;
}) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button onClick={() => setOpen(true)} variant="secondary">
				Edit
			</Button>
			{open ? (
				<EditBanAppeal appeal={appeal} onClose={() => setOpen(false)} />
			) : null}
		</>
	);
}
