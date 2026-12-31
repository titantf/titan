"use client";

import {
	CHAT_REPLACE_MODE_TEXT,
	type ChatReplaceChange,
	type ChatReplaceInput,
	type ChatReplaceRule,
	type ChatReplaceRules,
} from "@hype/contracts/chat-replace";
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
import { ChatReplaceForm } from "./form";

const KEY = ["admin", "chat-replace"] as const;
const PATH = "/api/admin/chat-replace";

interface Switch {
	enabled: boolean;
	rule: ChatReplaceRule;
}

function RuleRow({
	busy,
	onEdit,
	onRemove,
	onSwitch,
	rule,
	switching,
}: {
	busy: boolean;
	onEdit: () => void;
	onRemove: () => void;
	onSwitch: () => void;
	rule: ChatReplaceRule;
	/** A switch is being saved: an edit needs the version it answers. */
	switching: boolean;
}) {
	const switchLabel = rule.enabled ? "Switch off" : "Switch on";
	const day = formatDayUtc(rule.updatedAt.slice(0, 10));
	return (
		<li className="grid gap-3 rounded-2xl bg-card p-4">
			<div className="flex flex-wrap items-center gap-2">
				<h3 className="min-w-0 break-words font-medium text-sm">
					{rule.pattern}
				</h3>
				<StatusPill tone="neutral">
					{CHAT_REPLACE_MODE_TEXT[rule.mode].label}
				</StatusPill>
				{rule.enabled ? null : <StatusPill tone="neutral">Off</StatusPill>}
				<span className="text-muted-foreground text-xs">
					{rule.changedBy
						? `Changed ${day} by ${rule.changedBy.name}`
						: `Changed ${day}`}
				</span>
			</div>
			<p className="break-words text-sm">
				<span className="text-muted-foreground">Others read</span>{" "}
				{rule.replacement}
			</p>
			<div className="flex flex-wrap items-center gap-2">
				<Button
					aria-label={`Edit "${rule.pattern}"`}
					busy={busy}
					className="h-10 px-4"
					disabled={switching}
					onClick={onEdit}
					variant="secondary"
				>
					Edit
				</Button>
				<Button
					aria-label={`${switchLabel} "${rule.pattern}"`}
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
					description="Others then read this text as it was typed. Switch the rule off to keep it for later."
					destructive
					label={`Remove "${rule.pattern}"`}
					onConfirm={onRemove}
					title="Remove this rule?"
					variant="outline"
				>
					Remove
				</ConfirmButton>
			</div>
		</li>
	);
}

/** Every rule in the order they run, with add, edit, switch off and remove. */
export function ChatReplaceManager() {
	const queryClient = useQueryClient();
	/** The rule in the form, "new" for an empty form, null while it is shut. */
	const [open, setOpen] = useState<ChatReplaceRule | "new" | null>(null);
	const query = useQuery({
		queryFn: () => api.get<ChatReplaceRules>(PATH),
		queryKey: KEY,
	});
	const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
	const done = (message: string) => {
		toast.success(message);
		refresh();
	};
	const failed = (error: unknown) => {
		toast.error(errorMessage(error));
		// Someone else may have changed or removed the rule.
		refresh();
	};
	const save = useMutation({
		mutationFn: ({
			input,
			rule,
		}: {
			input: ChatReplaceInput;
			rule?: ChatReplaceRule;
		}) =>
			rule
				? api.put<ChatReplaceRule>(`${PATH}/${rule.id}`, {
						...input,
						version: rule.updatedAt,
					} satisfies ChatReplaceChange)
				: api.post<ChatReplaceRule>(PATH, input),
		onError: failed,
		onSuccess: (saved) => {
			setOpen(null);
			// Opened again before the list is back, it has the new version.
			changeLists<ChatReplaceRule>(
				queryClient,
				KEY,
				(row) => row.id === saved.id,
				() => saved
			);
			done("Saved. Game servers follow within 5 minutes.");
		},
	});
	const toggle = useInstantSave<Switch, ChatReplaceRule>({
		failed: ({ enabled }) =>
			`Could not switch the rule ${enabled ? "on" : "off"}`,
		onSaved: () =>
			toast.success("Saved. Game servers follow within 5 minutes."),
		refresh,
		save: ({ enabled, rule }) =>
			api.put<ChatReplaceRule>(`${PATH}/${rule.id}`, {
				enabled,
			} satisfies ChatReplaceChange),
		scope: KEY,
		views: [
			instantView<ChatReplaceRules, Switch, ChatReplaceRule>({
				queryKey: KEY,
				saved: (list, _vars, answer) =>
					changeRows<ChatReplaceRule, ChatReplaceRules>(
						list,
						(row) => row.id === answer.id,
						() => answer
					),
				show: (list, { enabled, rule }) =>
					changeRows<ChatReplaceRule, ChatReplaceRules>(
						list,
						(row) => row.id === rule.id,
						(row) => ({ ...row, enabled })
					),
			}),
		],
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.delete<{ ok: true }>(`${PATH}/${id}`),
		onError: failed,
		onSuccess: (_answer, id) => {
			changeLists<ChatReplaceRule>(
				queryClient,
				KEY,
				(row) => row.id === id,
				() => null
			);
			done("Removed. Game servers follow within 5 minutes.");
		},
	});
	const items = query.data?.items ?? [];
	const editing = open === "new" || open === null ? undefined : open;
	return (
		<Section
			actions={
				<Button className="h-10 px-4" onClick={() => setOpen("new")}>
					<PlusIcon /> Add a rule
				</Button>
			}
			description="They run from top to bottom. The names of mentioned players are never swapped."
			title="Rules"
		>
			<QueryState
				empty={
					<EmptyState
						hint="Everyone reads chat as it was typed."
						title="No rules"
					/>
				}
				error={firstLoadError(query)}
				errorTitle="Couldn't load the rules"
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<TableSkeleton />}
			>
				<ul className="grid gap-2">
					{items.map((rule) => (
						<RuleRow
							busy={save.isPending || remove.isPending}
							key={rule.id}
							onEdit={() => setOpen(rule)}
							onRemove={() => remove.mutate(rule.id)}
							onSwitch={() => toggle.mutate({ enabled: !rule.enabled, rule })}
							rule={rule}
							switching={toggle.isPending}
						/>
					))}
				</ul>
			</QueryState>
			{open ? (
				<ChatReplaceForm
					// An edit waits for a switch that is still being saved.
					busy={save.isPending || toggle.isPending}
					key={editing?.id ?? "new"}
					onClose={() => setOpen(null)}
					onSave={(input) => save.mutate({ input, rule: editing })}
					rule={editing}
				/>
			) : null}
		</Section>
	);
}
