"use client";

// The Contract Designer (/workshop/contracts/new): tasks as sentences, the
// money as a receipt that stays in view, and a live preview of the board card
// and the in-game ConTracker text. Every gate is shown before sending (level
// and account age with the player's own numbers, credits, limits); the
// server checks all of it again.
import type { PlayerContractLawCode } from "@hype/contracts/player-contract-rules";
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contract-rules";
import type {
	PlayerContractCreateResult,
	PlayerContractOptions,
} from "@hype/contracts/player-contracts";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { CircleAlertIcon } from "lucide-react";
import { useState } from "react";

import { ApiError, api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { draftProblems, EMPTY_DRAFT, newTask, receipt, toInput } from "./draft";
import { DesignerFields } from "./fields";
import { Preview } from "./preview";
import { Receipt, ReceiptBar } from "./receipt";
import { Submitted } from "./submitted";

export function ContractDesigner({
	author,
	options,
}: {
	author: { avatar: string; name: string; steamId: string };
	options: PlayerContractOptions;
}) {
	const [draft, setDraft] = useState(() => {
		// Start with one task on an objective that is open for jobs: the
		// default when it is, else the first open one, else none.
		const open = EMPTY_DRAFT.tasks.filter((t) =>
			options.modules.some((m) => m.code === t.code)
		);
		const first = options.modules[0]?.code;
		return {
			...EMPTY_DRAFT,
			tasks:
				open.length > 0 || !first
					? open
					: [newTask(first as PlayerContractLawCode)],
		};
	});
	const [view, setView] = useState<"design" | "preview">("design");
	const attempt = useAttemptKey();
	const money = receipt(draft, options.balanceCents, options.todayFundedCents);
	const problems = draftProblems(draft);
	if (draft.tasks.length === 0) {
		problems.push("Add at least one task.");
	}
	const gates = options.eligibility?.reasons ?? [];
	const create = useMutation({
		mutationFn: () => {
			const body = toInput(draft);
			return api.post<PlayerContractCreateResult>(
				"/api/player-contracts",
				body,
				{
					idempotencyKey: attempt.keyFor(body),
				}
			);
		},
		onSuccess: () => attempt.reset(),
	});
	if (create.data) {
		return <Submitted result={create.data} />;
	}
	const input = toInput(draft);
	const preview = (
		<Preview
			job={{
				author,
				description: input.description,
				durationDays: draft.durationDays,
				name: input.name,
				rewardCents: money.rewardCents,
				runLimitHours: draft.runLimitHours,
				slots: input.slots,
				tasks: input.tasks,
			}}
		/>
	);
	const blocked = gates.length > 0 || problems.length > 0 || !money.ok;
	const submit = (
		<div className="space-y-2">
			{create.error ? (
				<p className="text-destructive text-sm" role="alert">
					{create.error instanceof ApiError
						? create.error.message
						: "Something went wrong. Try again."}
				</p>
			) : null}
			{problems.length > 0 ? (
				<ul className="text-muted-foreground space-y-0.5 text-xs">
					{problems.map((p) => (
						<li key={p}>{p}</li>
					))}
				</ul>
			) : null}
			<Button
				className="w-full"
				disabled={blocked || create.isPending}
				onClick={() => create.mutate()}
				size="lg"
			>
				{create.isPending
					? "Paying..."
					: `Pay ${money.lines.find((l) => l.label === "Total")?.value} and post`}
			</Button>
			<p className="text-muted-foreground text-xs">
				{options.trusted
					? "Your jobs go live at once."
					: `New authors' jobs wait for staff review (up to ${L.reviewTimeoutHours} hours, a full refund if nobody reviews it).`}
			</p>
		</div>
	);
	return (
		<div className="space-y-4">
			{gates.length > 0 ? (
				<Alert variant="destructive">
					<CircleAlertIcon />
					<AlertTitle>You cannot post a job yet</AlertTitle>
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
				className="bg-muted/60 flex gap-1 rounded-lg p-1 lg:hidden"
				role="tablist"
			>
				{(["design", "preview"] as const).map((v) => (
					<button
						aria-selected={view === v}
						className={cn(
							"flex-1 rounded-md py-1.5 text-sm font-medium",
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
			<div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
				<div
					className={cn("space-y-4", view === "preview" && "hidden lg:block")}
				>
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
