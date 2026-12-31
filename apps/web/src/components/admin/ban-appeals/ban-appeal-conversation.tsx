"use client";

// The two threads of a ban appeal (/admin/ban-appeals, #1629): the
// conversation the player reads, and the notes only staff read.
import {
	type AdminBanAppealDetail,
	BAN_APPEAL_NOTE_MAX,
} from "@hype/contracts/admin-ban-appeals";
import { BAN_APPEAL_TEXT_MAX } from "@hype/contracts/ban-appeal";
import { Button } from "@hype/ui/components/button";
import { Textarea } from "@hype/ui/components/textarea";
import { ReplyIcon } from "lucide-react";
import { useId } from "react";

import { CaseSection, FoldSection } from "@/components/admin/kit/case-card";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { draftKey } from "@/lib/form-draft";
import { toast } from "@/lib/toast";

import { AppealMessages } from "./ban-appeal-messages";
import { useAddAppealNote, useReplyToAppeal } from "./use-ban-appeals";

const NO_REPLY = { message: "", open: false };
const NO_NOTE = { text: "" };

/**
 * A button until staff want to answer, then the box to write in. What is typed
 * stays in this tab until it is sent, so a refresh or Back keeps it.
 */
function ReplyForm({ number }: { number: number }) {
	const id = useId();
	const { data: me } = useMe();
	const [{ message, open }, setDraft, clearDraft] = useSessionDraft(
		draftKey("staff-appeal-reply", me?.user.id, String(number)),
		NO_REPLY
	);
	const setOpen = (next: boolean) =>
		setDraft((draft) => ({ ...draft, open: next }));
	const form = useFormErrors();
	const reply = useReplyToAppeal(number, () => {
		clearDraft();
		setDraft(NO_REPLY);
		toast.success("Reply sent.");
	});
	if (!open) {
		return (
			<Button
				className="h-11 w-fit sm:h-8"
				onClick={() => setOpen(true)}
				variant="outline"
			>
				<ReplyIcon aria-hidden />
				Reply to the player
			</Button>
		);
	}
	return (
		<form
			className="grid min-w-0 gap-2"
			noValidate
			onSubmit={form.onSubmit(
				() => reply.mutate({ message: message.trim() }),
				() => ({ [id]: message.trim() ? null : "Write a reply first." })
			)}
		>
			{/* On its way: words typed now would be gone when the box empties. */}
			<div className="min-w-0" inert={reply.isPending}>
				<MarkdownEditor
					aria-label="Reply to the player"
					describedBy={form.invalid(id)["aria-describedby"]}
					id={id}
					invalid={form.invalid(id)["aria-invalid"]}
					maxLength={BAN_APPEAL_TEXT_MAX}
					onChange={(next) => {
						setDraft((draft) => ({ ...draft, message: next }));
						form.clear(id);
					}}
					placeholder="Reply to the player"
					rows={4}
					value={message}
				/>
			</div>
			{form.error(id)}
			<div className="flex justify-end gap-2">
				<Button onClick={() => setOpen(false)} variant="ghost">
					Cancel
				</Button>
				<Button busy={reply.isPending} type="submit">
					{reply.isPending ? "Sending…" : "Send reply"}
				</Button>
			</div>
		</form>
	);
}

/** The appeal and every reply, oldest first, with the reply box while open. */
export function Conversation({ appeal }: { appeal: AdminBanAppealDetail }) {
	const { reply } = appeal.can;
	return (
		<CaseSection hint="The player reads this." title="Conversation">
			<AppealMessages messages={appeal.messages} />
			{reply.text ? (
				<p className="text-muted-foreground text-sm">{reply.text}</p>
			) : null}
			{reply.ok ? <ReplyForm number={appeal.number} /> : null}
		</CaseSection>
	);
}

/** Notes between staff; the player never sees them. */
export function StaffNotes({ appeal }: { appeal: AdminBanAppealDetail }) {
	const id = useId();
	const { data: me } = useMe();
	const [{ text }, setDraft, clearDraft] = useSessionDraft(
		draftKey("staff-appeal-note", me?.user.id, String(appeal.number)),
		NO_NOTE
	);
	const form = useFormErrors();
	const add = useAddAppealNote(appeal.number, () => {
		clearDraft();
		setDraft(NO_NOTE);
		toast.success("Note added.");
	});
	return (
		<FoldSection
			open={appeal.notes.length > 0}
			title={`Staff notes (${appeal.notes.length})`}
		>
			<p className="text-muted-foreground text-sm">Only staff read these.</p>
			{appeal.notes.length > 0 ? (
				<ul className="mt-3 grid gap-3 text-sm">
					{appeal.notes.map((note) => (
						<li className="min-w-0" key={note.id}>
							<p className="flex flex-wrap items-baseline gap-x-2">
								<span className="font-medium">{note.author}</span>
								<StaffTime
									className="text-muted-foreground text-xs"
									date={note.createdAt}
									line
									relative={false}
								/>
							</p>
							<p className="whitespace-pre-wrap break-words">{note.text}</p>
						</li>
					))}
				</ul>
			) : null}
			<form
				className="mt-3 grid gap-2"
				noValidate
				onSubmit={form.onSubmit(
					() => add.mutate({ text: text.trim() }),
					() => ({ [id]: text.trim() ? null : "Write a note first." })
				)}
			>
				<Textarea
					aria-label="New staff note"
					id={id}
					maxLength={BAN_APPEAL_NOTE_MAX}
					onChange={(e) => {
						setDraft({ text: e.target.value });
						form.clear(id);
					}}
					placeholder="Add a note for staff"
					// Words typed while it is sent would be gone with it.
					readOnly={add.isPending}
					rows={3}
					value={text}
					{...form.invalid(id)}
				/>
				{form.error(id)}
				<div className="flex justify-end">
					<Button busy={add.isPending} type="submit" variant="secondary">
						{add.isPending ? "Adding…" : "Add note"}
					</Button>
				</div>
			</form>
		</FoldSection>
	);
}
