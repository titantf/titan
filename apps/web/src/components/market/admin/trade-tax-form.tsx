"use client";

import type {
	TradeTaxInput,
	TradeTaxSettings,
} from "@hype/contracts/trade-tax";
import { afterTradeTax, TRADE_TAX_MAX } from "@hype/contracts/trade-tax-limits";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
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

import { SideWords } from "../side-words";

const PATH = "/api/admin/trade-tax";
const KEY = ["admin", "trade-tax"] as const;
/** The amounts of the example under the field: $10.00 and 100 gems. */
const EXAMPLE = { credits: 1000, gems: 100, items: [] };

function TaxEditor({ data }: { data: TradeTaxSettings }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [draft, setDraft] = useState(String(data.percent));
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: (body: TradeTaxInput) =>
			api.put<TradeTaxSettings>(PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			setReason("");
			setDraft(String(res.percent));
			queryClient.setQueryData(KEY, res);
			toast.success(
				res.percent === 0
					? "Saved. Trades have no tax."
					: `Saved. Trades have a tax of ${res.percent}% now.`
			);
		},
	});
	const percent = Number(draft);
	const validPercent =
		draft.trim() !== "" &&
		Number.isInteger(percent) &&
		percent >= 0 &&
		percent <= TRADE_TAX_MAX;
	const valid = validPercent && reason.trim().length >= MIN_REASON_LENGTH;
	const submit = (e: FormEvent) => {
		e.preventDefault();
		save.mutate({ percent, reason: reason.trim() });
	};
	return (
		<Panel>
			<PanelTitle
				hint={
					data.updatedAt
						? `Last changed ${formatDateTime(data.updatedAt)}`
						: "Off until you set it"
				}
				title="Tax on credits and gems"
			/>
			<form className="mt-4 grid gap-4" onSubmit={submit}>
				<Field>
					<FieldLabel htmlFor="trade-tax-percent">Percent</FieldLabel>
					<Input
						id="trade-tax-percent"
						inputMode="numeric"
						max={TRADE_TAX_MAX}
						min={0}
						onChange={(e) => setDraft(e.target.value)}
						required
						step={1}
						type="number"
						value={draft}
					/>
					<FieldDescription>
						Whoever gets the credits or gems pays it. 0 switches it off.
						{validPercent && percent > 0 ? (
							<>
								{" "}
								Of <SideWords side={EXAMPLE} />, a player gets{" "}
								<SideWords side={afterTradeTax(EXAMPLE, percent)} />.
							</>
						) : null}
					</FieldDescription>
					<FieldDescription>
						Open offers keep the tax they were sent with. A player who accepts
						one sees the new numbers first. An offer ends when its sender would
						get less than they asked for.
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor="trade-tax-reason">Reason</FieldLabel>
					<Textarea
						id="trade-tax-reason"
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

/** The tax on player trades (#147). Admins and up. */
export function TradeTaxForm() {
	const query = useQuery({
		queryFn: () => api.get<TradeTaxSettings>(PATH),
		queryKey: KEY,
	});
	return (
		<QueryState
			empty={null}
			error={firstLoadError(query)}
			errorTitle="Couldn't load the trade tax"
			isEmpty={false}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<SkeletonList className="h-16" count={3} />}
		>
			{query.data ? <TaxEditor data={query.data} /> : null}
		</QueryState>
	);
}
