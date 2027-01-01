"use client";

import {
	STRIKE_LIMITS,
	type StrikeSettings,
	type StrikeSettingsInput,
	type StrikeSettingsResponse,
} from "@hype/contracts/strikes";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { toastError } from "@/components/commerce/use-api-error";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { useSavedForm } from "@/hooks/use-saved-form";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { formatDateTime } from "@/lib/format";
import { toast } from "@/lib/toast";

const PATH = "/api/admin/strikes/settings";
const KEY = ["admin", "strikes", "settings"] as const;

/** What the rules mean, in one line. */
const rulesText = ({ autoBan, limit }: StrikeSettingsResponse): string =>
	autoBan
		? `Strike ${limit} is a permanent ban on the site and every server. Staff lose their staff rights with it.`
		: "The automatic ban is off: strikes count, but nobody is banned by them.";

const toDraft = ({ autoBan, limit }: StrikeSettings) => ({
	autoBan,
	limit: String(limit),
});

function SettingsEditor({ data }: { data: StrikeSettingsResponse }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	// The page shows its last copy first: the fields follow the newer rules.
	const { draft, saved, setDraft } = useSavedForm(data, toDraft);
	const { autoBan, limit } = draft;
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: (body: StrikeSettingsInput) =>
			api.put<StrikeSettingsResponse>(PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res, sent) => {
			attempt.reset();
			setReason("");
			saved(toDraft(sent), res);
			queryClient.setQueryData(KEY, res);
			toast.success(`Saved. ${rulesText(res)}`);
		},
	});
	const parsed = Number(limit);
	const valid =
		Number.isInteger(parsed) &&
		parsed >= STRIKE_LIMITS.minLimit &&
		parsed <= STRIKE_LIMITS.maxLimit &&
		reason.trim().length >= 3;
	const submit = (e: FormEvent) => {
		e.preventDefault();
		save.mutate({ autoBan, limit: parsed, reason: reason.trim() });
	};
	return (
		<Panel>
			<PanelTitle
				hint={`${
					data.updatedAt
						? `Last changed ${formatDateTime(data.updatedAt)}.`
						: "Using the defaults."
				} A change counts from the next strike; nobody is banned or unbanned by saving.`}
				title="Strike rules (root)"
			/>
			<form className="mt-4 grid gap-4" onSubmit={submit}>
				<div className="grid gap-4 sm:grid-cols-2">
					<Field>
						<FieldLabel htmlFor="strikes-limit">Strike limit</FieldLabel>
						<Input
							id="strikes-limit"
							inputMode="numeric"
							max={STRIKE_LIMITS.maxLimit}
							min={STRIKE_LIMITS.minLimit}
							onChange={(e) =>
								setDraft((d) => ({ ...d, limit: e.target.value }))
							}
							required
							step={1}
							type="number"
							value={limit}
						/>
						<FieldDescription>
							The strike that means a permanent ban, from{" "}
							{STRIKE_LIMITS.minLimit} to {STRIKE_LIMITS.maxLimit}.
						</FieldDescription>
					</Field>
					<div className="flex items-start justify-between gap-4">
						<div className="grid min-w-0 gap-1">
							<FieldLabel htmlFor="strikes-autoBan">Automatic ban</FieldLabel>
							<FieldDescription>
								The strike that reaches the limit bans for good by itself. Off:
								strikes only count.
							</FieldDescription>
						</div>
						<Switch
							checked={autoBan}
							id="strikes-autoBan"
							onCheckedChange={(on) => setDraft((d) => ({ ...d, autoBan: on }))}
						/>
					</div>
				</div>
				<Field>
					<FieldLabel htmlFor="strikes-settings-reason">Reason</FieldLabel>
					<Textarea
						id="strikes-settings-reason"
						maxLength={500}
						minLength={3}
						onChange={(e) => setReason(e.target.value)}
						required
						value={reason}
					/>
					<FieldDescription>
						Stored in the staff audit log, which every admin can read.
					</FieldDescription>
				</Field>
				<div className="flex justify-end">
					<Button busy={save.isPending} disabled={!valid} type="submit">
						{save.isPending ? "Saving…" : "Save strike rules"}
					</Button>
				</div>
			</form>
		</Panel>
	);
}

/** The strike limit and the automatic ban: a form for root, words for others. */
export function StrikeSettingsForm({ canEdit }: { canEdit: boolean }) {
	const query = useQuery({
		queryFn: () => api.get<StrikeSettingsResponse>(PATH),
		queryKey: KEY,
	});
	return (
		<QueryState
			empty={null}
			error={firstLoadError(query)}
			isEmpty={false}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<SkeletonList className="h-16" count={1} />}
		>
			{query.data && canEdit ? <SettingsEditor data={query.data} /> : null}
			{query.data && !canEdit ? (
				<Panel>
					<PanelTitle
						hint={`${rulesText(query.data)} Root sets these rules.`}
						title="How strikes work"
					/>
				</Panel>
			) : null}
		</QueryState>
	);
}
