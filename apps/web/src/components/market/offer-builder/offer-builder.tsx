"use client";

import { TRADE_MESSAGE_MAX } from "@hype/contracts/market-limits";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { ArrowLeftRightIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useMe } from "@/hooks/use-me";
import { useAttemptKey } from "@/lib/attempt-keys";

import { type OfferPost, sendOfferRequest } from "../offer-source";
import type { MarketUser } from "../types";
import { useMarketAction } from "../use-market-action";
import { OfferCurrencyInputs } from "./offer-currency-inputs";
import {
	canGift,
	lockedAmounts,
	offerBlocker,
	type Side,
	sendOfferBody,
} from "./offer-draft";
import { OfferInventory } from "./offer-inventory";
import { OfferSidePanel } from "./offer-side-panel";
import { SendOfferButton } from "./send-offer-button";
import { useOfferDraft } from "./use-offer-draft";
import { useOfferInventories } from "./use-offer-inventories";

/** trade.php?partner=&secret=: build and send a trade offer. */
export function OfferBuilder({
	mine,
	onSent,
	partner,
	partnerRef,
	post,
	secret,
}: {
	/** Inventory items on your side from the start. */
	mine?: readonly string[];
	/** The offer is out; without it the page goes to the sent offers. */
	onSent?: () => void;
	partner: MarketUser;
	partnerRef: string;
	/** Set when the offer is made from a trade post (no trade URL secret). */
	post?: OfferPost;
	secret: string;
}) {
	const router = useRouter();
	const { data: me } = useMe();
	const [tab, setTab] = useState<Side>("mine");
	const [message, setMessage] = useState("");
	const [asGift, setAsGift] = useState(false);
	const { add, draft, remove, setAmount } = useOfferDraft(post?.items, mine);
	const {
		byId,
		mine: myInv,
		theirs: theirInv,
	} = useOfferInventories(partnerRef, secret, post);

	const attempt = useAttemptKey();
	const send = useMarketAction(
		() => {
			const body = sendOfferBody(draft, message, partnerRef, secret, asGift);
			return sendOfferRequest(body, attempt.keyFor(body), post);
		},
		{
			onSuccess: () => {
				attempt.reset();
				if (onSent) {
					onSent();
				} else {
					router.push("/trading?view=sent");
				}
			},
			success: () => "The trade offer was successfully sent.",
		}
	);

	const entriesOf = (side: Side) =>
		draft[side].items.flatMap((id) => byId.get(id) ?? []);
	const myBalance = me?.balances;
	const isMine = tab === "mine";
	const locked = lockedAmounts(draft, tab);

	return (
		<div className="space-y-4">
			<div className="flex flex-col items-stretch gap-3 md:flex-row md:items-center">
				<OfferSidePanel
					entries={entriesOf("mine")}
					onClearCredits={() => setAmount("mine", "credits", "")}
					onClearGems={() => setAmount("mine", "gems", "")}
					onRemove={(id) => remove("mine", id)}
					side={draft.mine}
					title="You"
					user={null}
				/>
				<ArrowLeftRightIcon className="mx-auto size-5 shrink-0 text-muted-foreground" />
				<OfferSidePanel
					entries={entriesOf("theirs")}
					onClearCredits={() => setAmount("theirs", "credits", "")}
					onClearGems={() => setAmount("theirs", "gems", "")}
					onRemove={(id) => remove("theirs", id)}
					side={draft.theirs}
					title={partner.name}
					user={partner}
				/>
			</div>
			<div className="flex flex-col gap-2 sm:flex-row sm:items-end">
				<div className="flex-1 space-y-1">
					<Label htmlFor="trade-message">Message</Label>
					<Textarea
						id="trade-message"
						maxLength={TRADE_MESSAGE_MAX}
						onChange={(e) => setMessage(e.target.value)}
						placeholder="Optional note for your partner"
						rows={2}
						value={message}
					/>
					{canGift(draft) ? (
						<Label className="flex items-center gap-2 pt-1 font-normal text-sm">
							<Checkbox
								checked={asGift}
								onCheckedChange={(checked) => setAsGift(checked === true)}
							/>
							Send as a gift: each item is marked "Gifted by" you
						</Label>
					) : null}
				</div>
				<SendOfferButton
					blocker={offerBlocker(draft)}
					onSend={() => send.mutate(undefined)}
					pending={send.isPending}
				/>
			</div>
			<OfferInventory
				onAdd={(ids) => add(tab, ids)}
				onRemove={(id) => remove(tab, id)}
				onTab={setTab}
				partner={partner}
				selected={draft[tab].items}
				source={isMine ? myInv : theirInv}
				tab={tab}
			>
				<OfferCurrencyInputs
					canCredits={
						!locked.credits &&
						(isMine
							? (myBalance?.credits ?? 0) > 0
							: Boolean(theirInv.data?.canRequestCredits))
					}
					canGems={
						!locked.gems &&
						(isMine
							? (myBalance?.gems ?? 0) > 0
							: Boolean(theirInv.data?.canRequestGems))
					}
					locked={locked.credits || locked.gems}
					maxCredits={isMine ? myBalance?.credits : undefined}
					maxGems={isMine ? myBalance?.gems : undefined}
					mine={isMine}
					onAmount={(kind, value) => setAmount(tab, kind, value)}
					side={draft[tab]}
				/>
			</OfferInventory>
		</div>
	);
}
