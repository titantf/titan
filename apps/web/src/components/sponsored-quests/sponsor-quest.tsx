"use client";

// The page of a sponsor: the form, and their own quests with where the credits
// are and a way to cancel.
import {
	SPONSORED_QUEST_LIMITS as L,
	type SponsoredQuestActionResult,
	type SponsoredQuestMine,
	type SponsoredQuestOptions,
	type SponsoredQuestSummary,
} from "@hype/contracts/sponsored-quests";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";

import { QuestFacts, STATUS_LABEL } from "./quest-facts";
import { SponsorQuestForm } from "./quest-form";

const KEY = ["sponsored-quests"] as const;

function CancelQuest({
	onDone,
	quest,
}: {
	onDone: () => void;
	quest: SponsoredQuestSummary;
}) {
	const [open, setOpen] = useState(false);
	const attempt = useAttemptKey();
	const cancel = useMutation({
		mutationFn: () =>
			api.post<SponsoredQuestActionResult>(
				`/api/sponsored-quests/${quest.id}/cancel`,
				undefined,
				{ idempotencyKey: attempt.keyFor(quest.id) }
			),
		onError: (error) => {
			attempt.settle(error);
			toast.error(errorMessage(error));
		},
		onSettled: onDone,
		onSuccess: () => {
			attempt.reset();
			toast.success("Quest cancelled");
		},
	});
	return (
		<>
			<Button
				busy={cancel.isPending}
				onClick={() => setOpen(true)}
				size="sm"
				variant="secondary"
			>
				Cancel
			</Button>
			<ConfirmDialog
				cancelLabel="Keep quest"
				confirmLabel="Cancel quest"
				description={
					quest.held > 0
						? `Players who have it can still finish it for up to ${L.holdHours} hours. The rest of the credits go back to you now.`
						: "All credits that were not paid go back to you now."
				}
				destructive
				onConfirm={() => cancel.mutate()}
				onOpenChange={setOpen}
				open={open}
				title="Cancel this quest?"
			/>
		</>
	);
}

function MyQuest({
	onChange,
	quest,
}: {
	onChange: () => void;
	quest: SponsoredQuestSummary;
}) {
	const open = quest.status === "pending" || quest.status === "live";
	return (
		<li className="space-y-3 rounded-xl bg-card p-4">
			<div className="flex flex-wrap items-start justify-between gap-2">
				<div className="min-w-0">
					<h3 className="break-words font-semibold">{quest.description}</h3>
					<p className="text-muted-foreground text-xs">
						As {quest.sponsor.name}
					</p>
				</div>
				<div className="flex items-center gap-2">
					<Badge variant="secondary">{STATUS_LABEL[quest.status]}</Badge>
					{open ? <CancelQuest onDone={onChange} quest={quest} /> : null}
				</div>
			</div>
			<QuestFacts quest={quest} />
		</li>
	);
}

export function SponsorQuest({
	mine: firstMine,
	options: firstOptions,
}: {
	mine: SponsoredQuestMine;
	options: SponsoredQuestOptions;
}) {
	const queryClient = useQueryClient();
	const options = useQuery({
		initialData: firstOptions,
		queryFn: () =>
			api.get<SponsoredQuestOptions>("/api/sponsored-quests/options"),
		queryKey: [...KEY, "options"],
	});
	const mine = useQuery({
		initialData: firstMine,
		queryFn: () => api.get<SponsoredQuestMine>("/api/sponsored-quests/mine"),
		queryKey: [...KEY, "mine"],
	});
	const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
	return (
		<div className="space-y-8">
			<section aria-labelledby="sponsor-new" className="space-y-3">
				<h2 className="font-semibold text-lg" id="sponsor-new">
					New sponsored quest
				</h2>
				<SponsorQuestForm options={options.data} refresh={refresh} />
			</section>
			<section aria-labelledby="sponsor-mine" className="space-y-3">
				<h2 className="font-semibold text-lg" id="sponsor-mine">
					My sponsored quests
				</h2>
				{mine.data.items.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						You have not sponsored a quest yet.
					</p>
				) : (
					<ul className="space-y-3">
						{mine.data.items.map((quest) => (
							<MyQuest key={quest.id} onChange={refresh} quest={quest} />
						))}
					</ul>
				)}
			</section>
		</div>
	);
}
