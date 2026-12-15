"use client";

import type { TicketCategoryGroup } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import { Field, FieldGroup, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";
import { useSubmit } from "./use-submit";

export function NewTicketForm({ groups }: { groups: TicketCategoryGroup[] }) {
	const router = useRouter();
	const [category, setCategory] = useState("");
	const [subject, setSubject] = useState("");
	const [message, setMessage] = useState("");
	const form = useFormErrors();
	const submit = useSubmit(
		() =>
			api.post<{ number: number }>("/api/support/tickets", {
				category,
				message,
				subject,
			}),
		{
			onSuccess: (r) => router.push(`/tickets/${r.number}` as Route),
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
					<NativeSelect
						id="ticket-category"
						onChange={(e) => {
							setCategory(e.target.value);
							form.clear("ticket-category");
						}}
						{...form.invalid("ticket-category")}
						required
						value={category}
					>
						<option disabled value="">
							Select a category
						</option>
						{groups.map((g) => (
							<optgroup key={g.label} label={g.label}>
								{g.options.map((o) => (
									<option key={`${g.label}-${o}`} value={o}>
										{o}
									</option>
								))}
							</optgroup>
						))}
					</NativeSelect>
					{form.error("ticket-category")}
				</Field>
				<Field>
					<FieldLabel htmlFor="ticket-subject">Subject</FieldLabel>
					<Input
						id="ticket-subject"
						maxLength={150}
						onChange={(e) => {
							setSubject(e.target.value);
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
							setMessage(value);
							form.clear("ticket-message");
						}}
						placeholder="Please clearly describe the issue with great detail. You should include evidence where appropriate."
						rows={11}
						value={message}
					/>
					{form.error("ticket-message")}
				</Field>
				<div className="flex justify-end">
					<Button disabled={submit.isPending} type="submit">
						{submit.isPending ? "Opening…" : "Open ticket"}
					</Button>
				</div>
			</FieldGroup>
		</form>
	);
}
