"use client";

import {
	type TicketCategoryGroup,
	ticketCategoryLabel,
} from "@hype/contracts/support";
import { canBePublicTopic } from "@hype/contracts/support-topics";
import { Button } from "@hype/ui/components/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useSubmit } from "@/components/support/use-submit";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useKeptAttempt } from "@/hooks/use-kept-attempt";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";

const READERS = [
	{ label: "Only me and staff", value: "private" },
	{ label: "Everyone", value: "public" },
] as const;

/**
 * Who can read the new ticket (#166). Private unless the player says
 * otherwise, and only asked where a ticket may be public.
 */
function ReadersField({
	isPublic,
	onChange,
}: {
	isPublic: boolean;
	onChange: (isPublic: boolean) => void;
}) {
	return (
		<Field>
			<FieldLabel htmlFor="ticket-readers">Who can read it</FieldLabel>
			<OptionSelect
				aria-describedby="ticket-readers-note"
				id="ticket-readers"
				onValueChange={(next) => onChange(next === "public")}
				options={READERS}
				value={isPublic ? "public" : "private"}
			/>
			<FieldDescription id="ticket-readers-note">
				{isPublic
					? "Everyone sees your name, the subject and this message, and can comment. Leave out private details. Replies stay private until you pick them."
					: "You can make it public later."}
			</FieldDescription>
		</Field>
	);
}

const EMPTY = { category: "", message: "", readers: "private", subject: "" };

/**
 * A new ticket. What the player types stays in this tab until the ticket is
 * open, so signing in again or a refresh keeps it; `userId` keeps it from
 * the next account in the same tab.
 */
export function NewTicketForm({
	groups,
	userId,
}: {
	groups: TicketCategoryGroup[];
	userId: string;
}) {
	const router = useRouter();
	const [draft, setDraft, clearDraft] = useSessionDraft(
		`titan:ticket-draft:${userId}`,
		EMPTY
	);
	const { message, readers, subject } = draft;
	// A kept category may be gone from the list since.
	const category = groups.some((g) => g.options.includes(draft.category))
		? draft.category
		: "";
	const change = (next: Partial<typeof EMPTY>) =>
		setDraft((now) => ({ ...now, ...next }));
	const canBePublic = canBePublicTopic(category);
	const isPublic = readers === "public" && canBePublic;
	const form = useFormErrors();
	// Sent again after a lost answer, also after a refresh, it opens the first
	// ticket: staff never get it twice.
	const attempt = useKeptAttempt(`titan:ticket-sent:${userId}`);
	const submit = useSubmit(
		() => {
			const body = {
				category,
				message,
				...(isPublic ? { public: true } : {}),
				subject,
			};
			return attempt.send(body, (init) =>
				api.post<{ number: number }>("/api/support/tickets", body, init)
			);
		},
		{
			onSuccess: (r) => {
				clearDraft();
				router.push(`/tickets/${r.number}` as Route);
			},
			success: (r) => `Ticket #${r.number} opened. Staff reply on the ticket.`,
		}
	);
	return (
		<form
			noValidate
			onSubmit={form.onSubmit(
				() => submit.mutate(undefined),
				() => ({
					"ticket-message": message.trim() ? null : "This field is required.",
					"ticket-subject": subject.trim() ? null : "This field is required.",
				})
			)}
		>
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor="ticket-category">Category</FieldLabel>
					<OptionSelect
						id="ticket-category"
						onValueChange={(next) => {
							change({
								category: next,
								...(canBePublicTopic(next) ? {} : { readers: "private" }),
							});
							form.clear("ticket-category");
						}}
						{...form.invalid("ticket-category")}
						options={groups.map((g) => ({
							label: g.label,
							options: g.options.map((o) => ({
								label: ticketCategoryLabel(o),
								value: o,
							})),
						}))}
						placeholder="Select a category"
						required
						value={category}
					/>
					{form.error("ticket-category")}
				</Field>
				<Field>
					<FieldLabel htmlFor="ticket-subject">Subject</FieldLabel>
					<Input
						id="ticket-subject"
						maxLength={150}
						onChange={(e) => {
							change({ subject: e.target.value });
							form.clear("ticket-subject");
						}}
						{...form.invalid("ticket-subject")}
						placeholder="Overview of the issue"
						required
						value={subject}
					/>
					{form.error("ticket-subject")}
				</Field>
				<Field>
					<FieldLabel htmlFor="ticket-message">Message</FieldLabel>
					<MarkdownEditor
						describedBy={form.invalid("ticket-message")["aria-describedby"]}
						id="ticket-message"
						invalid={form.invalid("ticket-message")["aria-invalid"]}
						maxLength={8000}
						onChange={(value) => {
							change({ message: value });
							form.clear("ticket-message");
						}}
						placeholder="Please clearly describe the issue with great detail. You should include evidence where appropriate."
						rows={11}
						value={message}
					/>
					{form.error("ticket-message")}
				</Field>
				{canBePublic ? (
					<ReadersField
						isPublic={isPublic}
						onChange={(next) =>
							change({ readers: next ? "public" : "private" })
						}
					/>
				) : null}
				<div className="flex justify-end">
					<Button busy={submit.isPending} type="submit">
						{submit.isPending ? "Opening…" : "Open ticket"}
					</Button>
				</div>
			</FieldGroup>
		</form>
	);
}
