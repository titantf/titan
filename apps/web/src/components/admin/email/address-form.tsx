"use client";

import type { StaffEmailResult } from "@hype/contracts/staff-email";
import {
	normalizeStaffHandle,
	STAFF_EMAIL_DESTINATION_MAX,
	STAFF_EMAIL_HANDLE_MAX,
	staffHandleProblem,
} from "@hype/contracts/staff-email";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
	InputGroupText,
} from "@hype/ui/components/input-group";
import { useId, useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";

import { emailPath, useEmailChange } from "./email-state";

/**
 * Choose the handle and the inbox it forwards to. `userId` null: the
 * viewer's own address; else an owner sets it for that member.
 */
export function AddressForm({
	domain,
	initial,
	onCancel,
	onSaved,
	owner,
	userId,
}: {
	domain: string;
	initial: { destination: string; handle: string } | null;
	onCancel?: () => void;
	onSaved?: () => void;
	/** Whose inbox, in the copy: "your" or the member's name. */
	owner: string | null;
	userId: string | null;
}) {
	const id = useId();
	const handleId = `${id}-handle`;
	const destinationId = `${id}-destination`;
	const [handle, setHandle] = useState(initial?.handle ?? "");
	const [destination, setDestination] = useState(initial?.destination ?? "");
	const form = useFormErrors();
	const save = useEmailChange(() =>
		api.put<StaffEmailResult>(emailPath(userId), {
			destination: destination.trim(),
			handle: normalizeStaffHandle(handle, domain),
		})
	);
	const typed = normalizeStaffHandle(handle, domain);

	return (
		<form
			className="grid gap-4 sm:grid-cols-2"
			noValidate
			onSubmit={form.onSubmit(
				() => save.mutate(undefined, { onSuccess: () => onSaved?.() }),
				() => ({ [handleId]: staffHandleProblem(typed) })
			)}
		>
			<Field>
				<FieldLabel htmlFor={handleId}>Address</FieldLabel>
				<InputGroup>
					<InputGroupInput
						autoCapitalize="none"
						autoComplete="off"
						id={handleId}
						maxLength={STAFF_EMAIL_HANDLE_MAX + domain.length + 1}
						onChange={(e) => {
							setHandle(e.target.value);
							form.clear(handleId);
						}}
						placeholder="yourname"
						required
						spellCheck={false}
						value={handle}
						{...form.invalid(handleId)}
					/>
					<InputGroupAddon align="inline-end">
						<InputGroupText>@{domain}</InputGroupText>
					</InputGroupAddon>
				</InputGroup>
				{form.error(handleId) ?? (
					<FieldDescription>
						Lower-case letters, digits, dots, dashes and underscores. Team
						mailboxes such as support@ and abuse@ are kept.
					</FieldDescription>
				)}
			</Field>
			<Field>
				<FieldLabel htmlFor={destinationId}>Forward to</FieldLabel>
				<Input
					autoCapitalize="none"
					autoComplete="email"
					id={destinationId}
					maxLength={STAFF_EMAIL_DESTINATION_MAX}
					onChange={(e) => {
						setDestination(e.target.value);
						form.clear(destinationId);
					}}
					placeholder="you@gmail.com"
					required
					spellCheck={false}
					type="email"
					value={destination}
					{...form.invalid(destinationId)}
				/>
				{form.error(destinationId) ?? (
					<FieldDescription>
						{owner ? `${owner}'s own inbox` : "Your own inbox"}. Cloudflare
						sends a link there first; nothing is forwarded until it is clicked.
					</FieldDescription>
				)}
			</Field>
			<div className="flex flex-wrap gap-2 sm:col-span-2">
				<Button disabled={save.isPending} type="submit">
					{initial ? "Save changes" : "Create address"}
				</Button>
				{onCancel ? (
					<Button onClick={onCancel} type="button" variant="outline">
						Cancel
					</Button>
				) : null}
			</div>
		</form>
	);
}
