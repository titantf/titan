"use client";

import type {
	DailyQuoteChange,
	DailyQuoteInput,
	StaffDailyQuote,
	StaffDailyQuotes,
} from "@hype/contracts/daily-quotes";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { useState } from "react";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { firstLoadError, QueryState } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { formatDayUtc } from "@/lib/format";
import {
	changeLists,
	changeRows,
	instantView,
	useInstantSave,
} from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { Section, TableSkeleton } from "../shared";
import { DailyQuoteForm } from "./form";

const KEY = ["admin", "daily-quotes"] as const;
const PATH = "/api/admin/daily-quotes";

const savedText = (quote: StaffDailyQuote) =>
	quote.today ? "Saved. Players see the change from the next day." : "Saved.";

/** The form's quote, and the one it was opened with. */
interface Save {
	input: DailyQuoteInput;
	quote?: StaffDailyQuote;
}

interface Switch {
	enabled: boolean;
	quote: StaffDailyQuote;
}

function QuoteRow({
	busy,
	onEdit,
	onRemove,
	onSwitch,
	quote,
}: {
	busy: boolean;
	onEdit: () => void;
	onRemove: () => void;
	onSwitch: () => void;
	quote: StaffDailyQuote;
}) {
	const switchLabel = quote.enabled ? "Switch off" : "Switch on";
	return (
		<li className="grid gap-3 rounded-2xl bg-card p-4">
			<div className="flex flex-wrap items-center gap-2">
				<h3 className="font-medium text-sm">{quote.speaker}</h3>
				{quote.today ? <StatusPill tone="good">Today</StatusPill> : null}
				{quote.enabled ? null : <StatusPill tone="neutral">Off</StatusPill>}
				<span className="text-muted-foreground text-xs">
					{quote.lastShownOn
						? `Last shown ${formatDayUtc(quote.lastShownOn)}`
						: "Not shown yet"}
				</span>
			</div>
			<p className="break-words text-sm">{quote.text}</p>
			<div className="flex flex-wrap items-center gap-2">
				<Button
					aria-label={`Edit "${quote.text}"`}
					busy={busy}
					className="h-10 px-4"
					onClick={onEdit}
					variant="secondary"
				>
					Edit
				</Button>
				<Button
					aria-label={`${switchLabel} "${quote.text}"`}
					busy={busy}
					className="h-10 px-4"
					onClick={onSwitch}
					variant="secondary"
				>
					{switchLabel}
				</Button>
				<ConfirmButton
					busy={busy}
					className="h-10 px-4"
					confirmLabel="Remove"
					description={
						quote.today
							? "Players see this quote today. Another one takes its place at once."
							: "It leaves the list for good. Switch it off to keep it for later."
					}
					destructive
					label={`Remove "${quote.text}"`}
					onConfirm={onRemove}
					title="Remove this quote?"
					variant="outline"
				>
					Remove
				</ConfirmButton>
			</div>
		</li>
	);
}

/** Every quote, by speaker, with add, edit, switch off and remove. */
export function DailyQuotesManager() {
	const queryClient = useQueryClient();
	/** The quote in the form, "new" for an empty form, null while it is shut. */
	const [open, setOpen] = useState<StaffDailyQuote | "new" | null>(null);
	const query = useQuery({
		queryFn: () => api.get<StaffDailyQuotes>(PATH),
		queryKey: KEY,
	});
	const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
	const done = (message: string) => {
		toast.success(message);
		refresh();
	};
	const failed = (error: unknown) => {
		toast.error(errorMessage(error));
		// Someone else may have changed or removed the quote.
		refresh();
	};
	const save = useMutation({
		mutationFn: ({ input, quote }: Save) => {
			const change: DailyQuoteChange = { ...input, version: quote?.version };
			return quote
				? api.put<StaffDailyQuote>(`${PATH}/${quote.id}`, change)
				: api.post<StaffDailyQuote>(PATH, input);
		},
		onError: failed,
		onSuccess: (quote) => {
			setOpen(null);
			done(savedText(quote));
		},
	});
	const toggle = useInstantSave<Switch, StaffDailyQuote>({
		failed: ({ enabled }) =>
			`Could not switch the quote ${enabled ? "on" : "off"}`,
		onSaved: (quote) => toast.success(savedText(quote)),
		refresh,
		save: ({ enabled, quote }) =>
			// Only the switch: other staff may have changed the words since.
			api.put<StaffDailyQuote>(`${PATH}/${quote.id}`, {
				enabled,
			} satisfies DailyQuoteChange),
		scope: KEY,
		views: [
			instantView<StaffDailyQuotes, Switch, StaffDailyQuote>({
				queryKey: KEY,
				saved: (list, _vars, answer) =>
					changeRows<StaffDailyQuote, StaffDailyQuotes>(
						list,
						(row) => row.id === answer.id,
						() => answer
					),
				show: (list, { enabled, quote }) =>
					changeRows<StaffDailyQuote, StaffDailyQuotes>(
						list,
						(row) => row.id === quote.id,
						(row) => ({ ...row, enabled })
					),
			}),
		],
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.delete<{ ok: true }>(`${PATH}/${id}`),
		onError: failed,
		onSuccess: (_answer, id) => {
			changeLists<StaffDailyQuote>(
				queryClient,
				KEY,
				(row) => row.id === id,
				() => null
			);
			done("Removed.");
		},
	});
	const items = query.data?.items ?? [];
	const editing = open === "new" || open === null ? undefined : open;
	return (
		<Section
			actions={
				<Button className="h-10 px-4" onClick={() => setOpen("new")}>
					<PlusIcon /> Add a quote
				</Button>
			}
			description="By speaker. No quote comes back before the others had their day."
			title="Quotes"
		>
			<QueryState
				empty={
					<EmptyState
						hint="The Today menu shows no quote until you add one."
						title="No quotes"
					/>
				}
				error={firstLoadError(query)}
				errorTitle="Couldn't load the quotes"
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<TableSkeleton />}
			>
				<ul className="grid gap-2">
					{items.map((quote) => (
						<QuoteRow
							busy={save.isPending || remove.isPending}
							key={quote.id}
							onEdit={() => setOpen(quote)}
							onRemove={() => remove.mutate(quote.id)}
							onSwitch={() => toggle.mutate({ enabled: !quote.enabled, quote })}
							quote={quote}
						/>
					))}
				</ul>
			</QueryState>
			{open ? (
				<DailyQuoteForm
					// An edit waits for a switch that is still being saved.
					busy={save.isPending || toggle.isPending}
					key={editing?.id ?? "new"}
					onClose={() => setOpen(null)}
					onSave={(input) => save.mutate({ input, quote: editing })}
					quote={editing}
				/>
			) : null}
		</Section>
	);
}
