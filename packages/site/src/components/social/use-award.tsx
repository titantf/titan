"use client";

import { AWARDS, type Award, type AwardCount } from "@hype/contracts/awards";
import type { AwardsResponse } from "@hype/contracts/post-extras";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GiftIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { MenuAction } from "@/components/core/action-menu";
import { ConfirmDialog } from "@/components/core/confirm-button";
import {
	CurrencyAmount,
	CurrencyText,
} from "@/components/core/currency-amount";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { countLabel, formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import { AwardIcon } from "./award-mark";
import { errorToast } from "./feedback";

/** What the player has, against the price. */
const awardBalance = (gems: number, price: number): string =>
	gems < price
		? `You have ${countLabel(gems, "gem")}, ${formatNumber(price - gems)} short.`
		: `You have ${countLabel(gems, "gem")}.`;

/** The awards and their prices, to pick one from. */
function AwardPicker({
	gems,
	onOpenChange,
	onPick,
	open,
	what,
}: {
	gems: number | undefined;
	onOpenChange: (open: boolean) => void;
	onPick: (award: Award) => void;
	open: boolean;
	what: "post" | "thread";
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="gap-3 sm:max-w-[400px]">
				<DialogHeader>
					<DialogTitle>Give an award</DialogTitle>
					<DialogDescription>
						{`Everyone sees it on the ${what}. `}
						{gems === undefined ? null : (
							<CurrencyText>{`You have ${countLabel(gems, "gem")}.`}</CurrencyText>
						)}
					</DialogDescription>
				</DialogHeader>
				<ul className="space-y-1">
					{AWARDS.map((award) => (
						<li key={award.id}>
							<button
								className="flex min-h-[44px] w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left outline-none transition-colors hover:bg-tint focus-visible:bg-tint"
								onClick={() => onPick(award)}
								type="button"
							>
								<AwardIcon award={award.id} className="size-5 shrink-0" />
								<span className="min-w-0 flex-1 font-medium">{award.name}</span>
								<CurrencyAmount amount={award.gems} currency="gems" />
							</button>
						</li>
					))}
				</ul>
			</DialogContent>
		</Dialog>
	);
}

/**
 * "Give an award" in the menu of someone else's post or thread (#172): pick
 * one, then agree to its price. The server checks who may give, the price and
 * the balance.
 */
export function useAwardMenu({
	address,
	canAward,
	onAwarded,
	what,
}: {
	/** The API address of the post or thread, without a slash at the end. */
	address: string;
	canAward: boolean;
	/** All awards it has now. */
	onAwarded: (awards: AwardCount[]) => void;
	what: "post" | "thread";
}): { actions: MenuAction[]; dialogs: ReactNode } {
	const me = useMe();
	const invalidateMe = useInvalidateMe();
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [picking, setPicking] = useState(false);
	const [asking, setAsking] = useState(false);
	// Kept after the question closes, so its text stays while it fades out.
	const [award, setAward] = useState<Award>(AWARDS[0]);
	const give = useMutation({
		mutationFn: (picked: Award) => {
			const body = { award: picked.id, gems: picked.gems };
			return api.post<AwardsResponse>(`${address}/awards`, body, {
				idempotencyKey: attempt.keyFor(body),
			});
		},
		onError: (error) => {
			attempt.settle(error);
			errorToast(error);
			invalidateMe();
		},
		onSuccess: ({ awards }, given) => {
			attempt.reset();
			toast.success(`You gave the ${given.name} award`);
			onAwarded(awards);
			invalidateMe();
			queryClient.invalidateQueries({ queryKey: ["awards", address] });
		},
	});
	const gems = me.data?.balances.gems;
	return {
		actions: canAward
			? [
					{
						disabled: give.isPending,
						icon: <GiftIcon />,
						id: "award",
						label: "Give an award",
						onSelect: () => setPicking(true),
					},
				]
			: [],
		dialogs: (
			<>
				<AwardPicker
					gems={gems}
					onOpenChange={setPicking}
					onPick={(picked) => {
						setAward(picked);
						setPicking(false);
						setAsking(true);
					}}
					open={picking}
					what={what}
				/>
				<ConfirmDialog
					body={
						<div className="flex items-center gap-3 max-sm:justify-center">
							<span className="grid size-11 shrink-0 place-items-center rounded-full bg-tint">
								<AwardIcon award={award.id} className="size-5" />
							</span>
							{gems === undefined ? null : (
								<p className="text-muted-foreground text-sm">
									<CurrencyText>{awardBalance(gems, award.gems)}</CurrencyText>
								</p>
							)}
						</div>
					}
					confirmDisabled={gems === undefined || gems < award.gems}
					confirmLabel="Give"
					description={`The award shows on the ${what} with your name in its list. The author does not get the gems, and they do not come back if the ${what} is deleted.`}
					onConfirm={() => give.mutate(award)}
					onOpenChange={setAsking}
					open={asking}
					title={`Give the ${award.name} award for ${formatNumber(award.gems)} gems?`}
				/>
			</>
		),
	};
}
