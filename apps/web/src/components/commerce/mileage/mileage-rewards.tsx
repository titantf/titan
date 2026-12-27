"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	FLAIR_KIND_LABEL,
	type FlairItem,
	findFlairItem,
} from "@hype/contracts/flair-catalog";
import type { MileageClaim, MileageSummary } from "@hype/contracts/mileage-api";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { toastError } from "@/components/commerce/use-api-error";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { MY_FLAIR_QUERY_KEY } from "@/components/flair/flair-key";
import { Swatch } from "@/components/flair/flair-preview";
import { WearButton } from "@/components/flair/wear-button";
import { SectionTitle } from "@/components/site/section-title";
import { api } from "@/lib/api-client";
import { useAttemptKeys } from "@/lib/attempt-keys";
import { formatNumberFull } from "@/lib/format";
import { toast } from "@/lib/toast";

import { MILEAGE_KEY } from "./use-mileage";

type Reward = MileageSummary["rewards"][number];

function useClaim() {
	const queryClient = useQueryClient();
	const attempts = useAttemptKeys();
	return useMutation({
		mutationFn: ({ itemId }: Reward) =>
			api.post<MileageClaim>(
				`/api/mileage/rewards/${itemId}/claim`,
				undefined,
				{ idempotencyKey: attempts.keyFor(itemId, itemId) }
			),
		onError: (error, { itemId }) => {
			attempts.settle(itemId, error);
			toastError(error);
			// Claimed or spent in another tab: show what is true now.
			queryClient.invalidateQueries({ queryKey: MILEAGE_KEY });
		},
		onSuccess: (_claim, { itemId }) => {
			attempts.done(itemId);
			toast.success("The look is yours", {
				description: "Press Wear it, or find it later in your Loadout.",
			});
			queryClient.invalidateQueries({ queryKey: MILEAGE_KEY });
			queryClient.invalidateQueries({ queryKey: MY_FLAIR_QUERY_KEY });
		},
	});
}

function RewardAction({
	balance,
	busy,
	name,
	onClaim,
	reward,
}: {
	balance: number;
	busy: boolean;
	name: string;
	onClaim: () => void;
	reward: Reward;
}) {
	const { cost, itemId, owned } = reward;
	if (owned) {
		return (
			<WearButton
				className="w-full"
				id={itemId}
				size="sm"
				variant="secondary"
			/>
		);
	}
	if (balance < cost) {
		return (
			<p className="flex h-8 items-center justify-center text-muted-foreground text-xs tabular-nums">
				{formatNumberFull(cost - balance)} more to go
			</p>
		);
	}
	const price = `${formatNumberFull(cost)} Mileage`;
	return (
		<ConfirmDialog
			confirmLabel="Claim it"
			description={`This costs ${price}. You will have ${formatNumberFull(balance - cost)} left. The look stays yours: it cannot be sold, traded or given back.`}
			onConfirm={onClaim}
			title={`Claim ${name}?`}
			trigger={<Button busy={busy} className="w-full" size="sm" />}
		>
			Claim
		</ConfirmDialog>
	);
}

/** The fixed list of looks. Nothing on it is random. */
export function MileageRewards({
	owner,
	summary,
}: {
	/** The viewer's SteamID64, for the pictures. */
	owner: string;
	summary: MileageSummary;
}) {
	const claim = useClaim();
	const rows = summary.rewards.flatMap((reward) => {
		const item: FlairItem | undefined = findFlairItem(reward.itemId);
		return item ? [{ item, reward }] : [];
	});
	return (
		<section aria-labelledby="rewards-heading" className="space-y-3">
			<SectionTitle
				hint="The same looks as in the Shop. One you claim here is yours to wear, not to sell or trade."
				id="rewards-heading"
			>
				Looks to claim
			</SectionTitle>
			<ul className="grid grid-cols-2 gap-3 max-[19rem]:grid-cols-1 sm:grid-cols-3 lg:grid-cols-4">
				{rows.map(({ item, reward }) => {
					const name = plainText(item.name);
					return (
						<li
							className="flex flex-col gap-3 rounded-xl bg-card p-3"
							key={item.id}
						>
							<Swatch item={item} kind={item.kind} owner={owner} />
							<div className="min-w-0 flex-1 space-y-0.5">
								<h3 className="truncate font-medium text-sm" title={name}>
									{name}
								</h3>
								<p className="flex flex-wrap justify-between gap-x-2 text-muted-foreground text-xs">
									<span>{FLAIR_KIND_LABEL[item.kind]}</span>
									<span className="tabular-nums">
										{reward.owned ? "Yours" : formatNumberFull(reward.cost)}
									</span>
								</p>
							</div>
							<RewardAction
								balance={summary.balance}
								busy={
									claim.isPending && claim.variables?.itemId === reward.itemId
								}
								name={name}
								onClaim={() => claim.mutate(reward)}
								reward={reward}
							/>
						</li>
					);
				})}
			</ul>
		</section>
	);
}
