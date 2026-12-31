"use client";

// "Trade yours" on somebody's wishlist (#4987): the offer builder with the
// viewer's spare copy on their side already.
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { FieldError } from "@hype/ui/components/field";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";

import { useInvalidateCommerce } from "@/components/commerce/hooks";
import { useAskBeforeClose } from "@/components/core/ask-before-close";
import { OfferBuilder } from "@/components/market/offer-builder/offer-builder";
import { partnerProblem } from "@/components/market/offer-builder/trade-url";
import type { PartnerCheck } from "@/components/market/types";
import {
	errorMessage,
	MARKET_KEY,
} from "@/components/market/use-market-action";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";

import type { WishPlayer } from "./wish-list";

function TradeBody({
	copyId,
	onSent,
	player,
}: {
	copyId: string;
	onSent: () => void;
	player: WishPlayer;
}) {
	const t = useT();
	const { data: check, error } = useQuery({
		queryFn: () =>
			api.get<PartnerCheck>("/api/market/trades/partner", {
				partner: player.id,
				secret: "",
			}),
		queryKey: [...MARKET_KEY, "wish-partner", player.id],
	});
	if (check?.status === "ok") {
		return (
			<OfferBuilder
				mine={[copyId]}
				onSent={onSent}
				partner={check.partner}
				partnerRef={player.id}
				secret=""
			/>
		);
	}
	const problem = error
		? errorMessage(error)
		: check && partnerProblem(check, t);
	return problem ? (
		<FieldError>{problem}</FieldError>
	) : (
		<Skeleton className="h-64 w-full" />
	);
}

export function WishTradeDialog({
	copyId,
	onClose,
	onSent,
	player,
}: {
	copyId: string;
	onClose: () => void;
	/** The offer went out: this window can be closed by then. */
	onSent: () => void;
	player: WishPlayer;
}) {
	const t = useT();
	const invalidate = useInvalidateCommerce();
	const ask = useAskBeforeClose({
		confirmLabel: t("Leave"),
		description: t("What you put in the offer is not kept."),
		onOpenChange: (open) => (open ? undefined : onClose()),
		title: t("Leave without sending?"),
	});
	return (
		<Dialog onOpenChange={ask.onOpenChange} open>
			<DialogContent className="sm:max-w-5xl" {...ask.inside}>
				<DialogHeader>
					<DialogTitle>
						{t("Trading with {name}", { name: player.name })}
					</DialogTitle>
					<DialogDescription>
						{t(
							"Your item is on your side. Nothing is held until your partner accepts."
						)}
					</DialogDescription>
				</DialogHeader>
				<TradeBody
					copyId={copyId}
					onSent={() => {
						onSent();
						invalidate();
					}}
					player={player}
				/>
				{ask.question}
			</DialogContent>
		</Dialog>
	);
}
