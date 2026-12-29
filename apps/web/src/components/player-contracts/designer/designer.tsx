"use client";

// The Contract Designer (/workshop/contracts/new): tasks as sentences, the
// money as a receipt that stays in view, and a live preview of the board card
// and the in-game ConTracker text. Every gate is shown before sending (level
// and account age with the player's own numbers, credits, limits); the
// server checks all of it again. `from` starts the draft from an existing
// contract (Duplicate, #1003).
import {
	PLAYER_CONTRACT_LIMITS as L,
	type PlayerContractLawCode,
} from "@hype/contracts/player-contract-rules";
import type {
	PlayerContractCreateInput,
	PlayerContractCreateResult,
	PlayerContractDetail,
	PlayerContractOptions,
} from "@hype/contracts/player-contracts";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleAlertIcon } from "lucide-react";
import { useState } from "react";

import { withCurrency } from "@/components/core/currency-amount";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { ApiError, api, attemptFinished } from "@/lib/api-client";
import { draftKey } from "@/lib/form-draft";
import { attemptFor, type KeptAttempt } from "@/lib/kept-attempt";
import { toast } from "@/lib/toast";
import { receipt } from "./cost";
import {
	type Draft,
	draftProblems,
	EMPTY_DRAFT,
	fromContract,
	keptDraft,
	newTask,
	previewTasks,
	toInput,
} from "./draft";
import { DesignerFields } from "./fields";
import { Preview } from "./preview";
import { Receipt, ReceiptBar } from "./receipt";
import { pickView } from "./reward-draft";
import { Submitted } from "./submitted";
import { TemplatePicker } from "./template-picker";
import type { ContractTemplate } from "./templates";
import { REWARD_ITEMS_KEY, useRewardItems } from "./use-reward-items";

const failureText = (error: Error) =>
	error instanceof ApiError
		? error.message
		: "Something went wrong. Try again.";

export function ContractDesigner({
	author,
	from,
	options,
}: {
	author: { avatar: string; name: string; steamId: string };

	/** The contract to duplicate, or null for a blank draft. */
	from: PlayerContractDetail | null;
	options: PlayerContractOptions;
}) {
	const [draft, setDraft] = useState<Draft>(() => {
		const copy = from ? fromContract(from, options) : null;
		if (copy && copy.tasks.length > 0) {
			return copy;
		}
		// Start with one task on an objective that is open for workshop
		// contracts: the default when it is, else the first open one, else none.
		const open = EMPTY_DRAFT.tasks.filter((t) =>
			options.modules.some((m) => m.code === t.code)
		);
		const first = options.modules[0]?.code;
		return {
			...(copy ?? EMPTY_DRAFT),
			tasks:
				open.length > 0 || !first
					? open
					: [newTask(first as PlayerContractLawCode)],
		};
	});
	const [view, setView] = useState<"design" | "preview">("design");
	// Kept with the draft, so paying again after a refresh is the same payment.
	const [sent, setSent] = useState<KeptAttempt | null>(null);
	const clearDraft = useKeptDraft(
		draftKey("contract-draft", author.steamId, from?.id ?? ""),
		{ ...draft, sent },
		({ sent: attempt, ...kept }) => {
			setDraft(keptDraft(kept, options));
			setSent(attempt);
		}
	);
	// A template brings its text and tasks; the money and the days stay.
	const startFrom = ({ draft: start, name }: ContractTemplate) => {
		const before = draft;
		setDraft({
			...draft,
			description: start.description,
			name: start.name,
			tasks: start.tasks,
		});
		toast.success(`Started from "${name}"`, {
			action: { label: "Undo", onClick: () => setDraft(before) },
		});
	};
	const queryClient = useQueryClient();
	const stock = useRewardItems().data ?? null;
	const money = receipt(
		draft,
		options.balanceCents,
		options.todayFundedCents,
		stock
	);
	const problems = draftProblems(draft);
	if (draft.tasks.length === 0) {
		problems.push("Add at least one task.");
	}
	const gates = options.eligibility?.reasons ?? [];
	const create = useMutation({
		mutationFn: ({
			body,
			idempotencyKey,
		}: {
			body: PlayerContractCreateInput;
			idempotencyKey: string;
		}) =>
			api.post<PlayerContractCreateResult>("/api/player-contracts", body, {
				idempotencyKey,
			}),
		onError: (error) => {
			// The same key can never succeed any more.
			if (attemptFinished(error)) {
				setSent(null);
			}
			// The reason may be an item that is gone: count them again.
			queryClient.invalidateQueries({ queryKey: REWARD_ITEMS_KEY });
		},
		onSuccess: () => {
			clearDraft();
			queryClient.invalidateQueries({ queryKey: REWARD_ITEMS_KEY });
		},
	});
	if (create.data) {
		return <Submitted result={create.data} />;
	}
	const input = toInput(draft);
	const post = () => {
		const attempt = attemptFor(sent, input);
		setSent(attempt);
		create.mutate({ body: input, idempotencyKey: attempt.key });
	};
	const preview = (
		<Preview
			job={{
				author,
				description: input.description,
				durationDays: draft.durationDays,
				itemRewards: draft.items.map(pickView),
				name: input.name,
				rewardCents: money.rewardCents,
				runLimitHours: draft.runLimitHours,
				slots: input.slots,
				tasks: previewTasks(draft, options.servers),
			}}
		/>
	);
	const blocked = gates.length > 0 || problems.length > 0 || !money.ok;
	const total = money.lines.find((l) => l.label === "Total")?.value;
	const submit = (
		<div className="space-y-2">
			{create.error ? (
				<p className="text-destructive text-sm" role="alert">
					{failureText(create.error)}
				</p>
			) : null}
			{problems.length > 0 ? (
				<ul className="space-y-0.5 text-muted-foreground text-xs">
					{problems.map((p) => (
						<li key={p}>{p}</li>
					))}
				</ul>
			) : null}
			<Button
				busy={create.isPending}
				className="w-full"
				disabled={blocked || create.isSuccess}
				onClick={post}
				size="lg"
			>
				<span>
					{create.isPending
						? "Paying..."
						: withCurrency(`Pay ${total} and post`)}
				</span>
			</Button>
			<p className="text-muted-foreground text-xs">
				{options.trusted
					? "Your contracts go live at once."
					: `New authors' contracts wait for staff review (up to ${L.reviewTimeoutHours} hours, a full refund if nobody reviews it).`}
			</p>
		</div>
	);
	return (
		<div className="space-y-4">
			{gates.length > 0 ? (
				<Alert variant="destructive">
					<CircleAlertIcon />
					<AlertTitle>You cannot post a contract yet</AlertTitle>
					<AlertDescription>
						<ul>
							{gates.map((g) => (
								<li key={g}>{g}</li>
							))}
						</ul>
					</AlertDescription>
				</Alert>
			) : null}
			<div
				className="flex gap-1 rounded-lg bg-muted/60 p-1 lg:hidden"
				role="tablist"
			>
				{(["design", "preview"] as const).map((v) => (
					<button
						aria-selected={view === v}
						className={cn(
							"pointer-coarse:min-h-[44px] flex-1 rounded-md py-1.5 font-medium text-sm",
							view === v ? "bg-background shadow-sm" : "text-muted-foreground"
						)}
						key={v}
						onClick={() => setView(v)}
						role="tab"
						type="button"
					>
						{v === "design" ? "Design" : "Preview"}
					</button>
				))}
			</div>
			<div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
				<div
					className={cn("space-y-4", view === "preview" && "hidden lg:block")}
				>
					<TemplatePicker modules={options.modules} onPick={startFrom} />
					<DesignerFields draft={draft} onChange={setDraft} options={options} />
					<div className="space-y-4 lg:hidden">
						<Receipt lines={money.lines} />
						{submit}
					</div>
					<ReceiptBar lines={money.lines} />
				</div>
				<aside className={cn(view === "design" && "hidden lg:block")}>
					<div className="space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
						<div className="hidden space-y-4 lg:block">
							<Receipt lines={money.lines} />
							{submit}
						</div>
						{preview}
					</div>
				</aside>
			</div>
		</div>
	);
}
