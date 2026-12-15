"use client";

import type { RewardTicketSummary } from "@hype/contracts/reward-tickets";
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
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import {
	TicketEntries,
	ticketEntriesKey,
} from "@/components/commerce/tickets/ticket-entries";
import { toastError } from "@/components/commerce/use-api-error";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { countLabel, formatNumberFull } from "@/lib/format";
import { toast } from "@/lib/toast";

function AdjustDialog({
	name,
	onOpenChange,
	open,
	userId,
}: {
	name: string;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	userId: string;
}) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [amount, setAmount] = useState("");
	const [reason, setReason] = useState("");
	const adjust = useMutation({
		mutationFn: (body: { delta: number; reason: string }) =>
			api.post<{ balance: number; delta: number; shortfall: number }>(
				`/api/admin/tickets/users/${userId}/adjust`,
				body,
				{ idempotencyKey: attempt.keyFor(body) }
			),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			const verb = res.delta >= 0 ? "Granted" : "Removed";
			toast.success(
				`${verb} ${countLabel(Math.abs(res.delta), "ticket")}. ${name} now has ${formatNumberFull(res.balance)}.`
			);
			setAmount("");
			setReason("");
			onOpenChange(false);
			queryClient.invalidateQueries({ queryKey: ["admin", "tickets", userId] });
			queryClient.invalidateQueries({
				queryKey: ticketEntriesKey(
					`/api/admin/tickets/users/${userId}/entries`
				),
			});
		},
	});
	const submit = (e: FormEvent) => {
		e.preventDefault();
		adjust.mutate({
			delta: Number.parseInt(amount, 10),
			reason: reason.trim(),
		});
	};
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<form className="grid gap-4" onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>Grant or remove tickets</DialogTitle>
						<DialogDescription>
							A positive number grants tickets to {name}, a negative number
							removes them (never below 0). Logged in the staff log.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor="tickets-adjust-amount">Tickets</FieldLabel>
						<Input
							id="tickets-adjust-amount"
							inputMode="numeric"
							max={1000}
							min={-1000}
							onChange={(e) => setAmount(e.target.value)}
							required
							step={1}
							type="number"
							value={amount}
						/>
						<FieldDescription>For example 5 or -5.</FieldDescription>
					</Field>
					<Field>
						<FieldLabel htmlFor="tickets-adjust-reason">Reason</FieldLabel>
						<Textarea
							id="tickets-adjust-reason"
							maxLength={500}
							minLength={3}
							onChange={(e) => setReason(e.target.value)}
							required
							value={reason}
						/>
					</Field>
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button
							disabled={
								adjust.isPending ||
								!Number.parseInt(amount, 10) ||
								reason.trim().length < 3
							}
							type="submit"
						>
							{adjust.isPending ? "Saving…" : "Save"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** Admin user page: the player's reward tickets, next to the ledger (admin+). */
export function UserTicketsPanel({
	name,
	userId,
}: {
	name: string;
	userId: string;
}) {
	const [open, setOpen] = useState(false);
	const summary = useQuery({
		queryFn: () =>
			api.get<RewardTicketSummary>(`/api/admin/tickets/users/${userId}`),
		queryKey: ["admin", "tickets", userId],
	});
	const hint = summary.data
		? `Balance ${formatNumberFull(summary.data.balance)}, earned ${formatNumberFull(summary.data.earned)}, redeemed ${formatNumberFull(summary.data.spent)}`
		: "Reward tickets for approved reports and workshop items";
	return (
		<Panel>
			<PanelTitle
				actions={
					<Button onClick={() => setOpen(true)} size="sm" variant="outline">
						Grant or remove
					</Button>
				}
				hint={hint}
				title="Tickets"
			/>
			<div className="max-h-96 overflow-y-auto">
				<TicketEntries
					empty={
						<p className="text-muted-foreground text-sm">No tickets yet.</p>
					}
					path={`/api/admin/tickets/users/${userId}/entries`}
				/>
			</div>
			<AdjustDialog
				name={name}
				onOpenChange={setOpen}
				open={open}
				userId={userId}
			/>
		</Panel>
	);
}
