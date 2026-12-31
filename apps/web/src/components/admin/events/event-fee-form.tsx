"use client";

import type {
	EventFeeInput,
	EventFeeSettings,
} from "@hype/contracts/event-fee";
import { EVENT_FEE_MAX } from "@hype/contracts/event-fee-limits";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";

import { toastError } from "@/components/commerce/use-api-error";
import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { formatDateTime } from "@/lib/format";
import { toast } from "@/lib/toast";

import { Panel, PanelTitle } from "../kit/surface";

const PATH = "/api/events/admin/fee";
const KEY = ["admin", "events", "fee"] as const;

function FeeEditor({ data }: { data: EventFeeSettings }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [draft, setDraft] = useState(String(data.gems));
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: (body: EventFeeInput) =>
			api.put<EventFeeSettings>(PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			setReason("");
			setDraft(String(res.gems));
			queryClient.setQueryData(KEY, res);
			toast.success("Saved. New events cost this from now on.");
		},
	});
	const gems = Number(draft);
	const valid =
		draft.trim() !== "" &&
		Number.isInteger(gems) &&
		gems >= 0 &&
		gems <= EVENT_FEE_MAX &&
		reason.trim().length >= MIN_REASON_LENGTH;
	const submit = (e: FormEvent) => {
		e.preventDefault();
		save.mutate({ gems, reason: reason.trim() });
	};
	return (
		<Panel>
			<PanelTitle
				hint={
					data.updatedAt
						? `Last changed ${formatDateTime(data.updatedAt)}`
						: "Using the default"
				}
				title="Price of a new event"
			/>
			<form className="mt-4 grid gap-4" onSubmit={submit}>
				<Field>
					<FieldLabel htmlFor="event-fee-gems">Gems</FieldLabel>
					<Input
						id="event-fee-gems"
						inputMode="numeric"
						max={EVENT_FEE_MAX}
						min={0}
						onChange={(e) => setDraft(e.target.value)}
						required
						step={1}
						type="number"
						value={draft}
					/>
					<FieldDescription>
						A player pays this to create an event and gets it back if staff
						reject the event. Staff don't pay. 0 makes events free.
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor="event-fee-reason">Reason</FieldLabel>
					<Textarea
						id="event-fee-reason"
						maxLength={500}
						minLength={MIN_REASON_LENGTH}
						onChange={(e) => setReason(e.target.value)}
						required
						value={reason}
					/>
					<FieldDescription>Stored in the staff audit log.</FieldDescription>
				</Field>
				<div className="flex justify-end">
					<Button busy={save.isPending} disabled={!valid} type="submit">
						{save.isPending ? "Saving…" : "Save"}
					</Button>
				</div>
			</form>
		</Panel>
	);
}

/** What a player pays to create an event (#396). Admins and up. */
export function EventFeeForm() {
	const query = useQuery({
		queryFn: () => api.get<EventFeeSettings>(PATH),
		queryKey: KEY,
	});
	return (
		<QueryState
			empty={null}
			error={firstLoadError(query)}
			errorTitle="Couldn't load the price of an event"
			isEmpty={false}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<SkeletonList className="h-16" count={3} />}
		>
			{query.data ? <FeeEditor data={query.data} /> : null}
		</QueryState>
	);
}
