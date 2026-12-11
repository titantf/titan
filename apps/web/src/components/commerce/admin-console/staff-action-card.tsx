"use client";

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { LabeledField } from "@/components/core/labeled-field";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { useAttemptKeys } from "../hooks";
import { toastError } from "../use-api-error";
import type { StaffAction } from "./staff-actions";
import { buildBody } from "./staff-fields";

interface Recipient {
	avatar: string;
	id: string;
	name: string;
	steamId: string;
}

/** The validated body and the resolved recipient waiting for confirmation. */
interface PendingGrant {
	body: Record<string, unknown>;
	recipient: Recipient | null;
}

/**
 * One staff form to a POST endpoint (idempotent per attempt). A Steam ID is
 * resolved to the player first, and the confirm dialog names them.
 */
export function StaffActionCard({ action }: { action: StaffAction }) {
	const { description, endpoint, extra, fields, invalidates, submit, title } =
		action;
	const queryClient = useQueryClient();
	const empty = Object.fromEntries(fields.map((f) => [f.name, ""]));
	const [values, setValues] = useState<Record<string, string>>(empty);
	const [pending, setPending] = useState<PendingGrant | null>(null);
	const [resolving, setResolving] = useState(false);
	const attempts = useAttemptKeys();
	const mutation = useMutation({
		mutationFn: ({ body }: PendingGrant) =>
			api.post(endpoint, body, {
				idempotencyKey: attempts.keyFor(JSON.stringify(body)),
			}),
		onError: (e) => toastError(e),
		onSuccess: (_res, { body, recipient: who }) => {
			attempts.done(JSON.stringify(body));
			toast.success(
				who ? `${title}: done for ${who.name || who.steamId}` : `${title}: done`
			);
			setValues(empty);
			setPending(null);
			if (invalidates) {
				queryClient.invalidateQueries({ queryKey: invalidates });
			}
		},
	});
	const onSubmit = async (e: FormEvent) => {
		e.preventDefault();
		const built = buildBody(fields, values, extra);
		if ("invalid" in built) {
			toast.error(`${built.invalid}: enter a valid amount`);
			return;
		}
		const { body } = built;
		let recipient: Recipient | null = null;
		if (typeof body.steamId === "string") {
			// Show who the Steam ID belongs to before anything is granted.
			setResolving(true);
			try {
				recipient = await api.get<Recipient>(
					"/api/commerce/admin/players/resolve",
					{ steamId: body.steamId }
				);
			} catch (error) {
				toastError(error);
				return;
			} finally {
				setResolving(false);
			}
		}
		setPending({ body, recipient });
	};
	return (
		<Card size="sm">
			<form onSubmit={onSubmit}>
				<CardHeader>
					<CardTitle>{title}</CardTitle>
					<CardDescription>{description}</CardDescription>
				</CardHeader>
				<CardContent className="space-y-2 py-3">
					{fields.map((f) => (
						<LabeledField key={f.name} label={f.label}>
							{(id) => (
								<Input
									id={id}
									inputMode={
										(f.kind ?? "text") === "text" ? undefined : "decimal"
									}
									onChange={(e) =>
										setValues((v) => ({ ...v, [f.name]: e.target.value }))
									}
									placeholder={f.placeholder}
									value={values[f.name] ?? ""}
								/>
							)}
						</LabeledField>
					))}
				</CardContent>
				<CardFooter>
					<Button disabled={mutation.isPending || resolving} type="submit">
						{submit}
					</Button>
				</CardFooter>
			</form>
			<ConfirmDialog
				confirmLabel={submit}
				description={
					pending ? (
						<span className="block space-y-1">
							{pending.recipient ? (
								<span className="block font-medium text-foreground">
									Recipient: {pending.recipient.name || "Unnamed"} (
									<span className="font-mono">{pending.recipient.steamId}</span>
									)
								</span>
							) : null}
							{fields
								.filter((f) => f.name !== "steamId")
								.map((f) => (
									<span className="block" key={f.name}>
										{f.label}: {values[f.name]?.trim() || "—"}
									</span>
								))}
						</span>
					) : null
				}
				onConfirm={() => {
					if (pending) {
						mutation.mutate(pending);
					}
				}}
				onOpenChange={(open) => {
					if (!open) {
						setPending(null);
					}
				}}
				open={pending !== null}
				title={`${title}?`}
			/>
		</Card>
	);
}
