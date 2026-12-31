"use client";

import { TRADE_MESSAGE_MAX } from "@hype/contracts/market-limits";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useKeptAttempt } from "@/hooks/use-kept-attempt";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";
import { draftKey } from "@/lib/form-draft";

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
	unlistedItems,
} from "./offer-draft";
import { OfferInventory } from "./offer-inventory";
import { OfferSidePanel } from "./offer-side-panel";
import { OfferSides } from "./offer-sides";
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
	const t = useT();
	const router = useRouter();
	const { data: me } = useMe();
	const [tab, setTab] = useState<Side>("mine");
	const about = post ? `post:${post.id}` : partner.steamId;
	// A page keeps the offer through a refresh and Back. A window (`onSent`)
	// does not: it asks before it closes.
	const { add, clear, draft, remove, setAmount, setAsGift, setMessage } =
		useOfferDraft(
			onSent ? null : draftKey("trade-offer", me?.user.id, about),
			post?.items,
			mine
		);
	const { asGift, message } = draft;
	const {
		byId,
		mine: myInv,
		theirs: theirInv,
	} = useOfferInventories(partnerRef, secret, post);
	const taxPercent = theirInv.data?.taxPercent ?? 0;

	const entriesOf = (side: Side) =>
		draft[side].items.flatMap((id) => byId.get(id) ?? []);
	// An item that can be traded may still not be a gift (#530).
	const giftRefused = entriesOf("mine").find((e) => e.refusals?.gift);
	const gift = asGift && !giftRefused;

	const attempt = useKeptAttempt(
		draftKey("trade-offer-sent", me?.user.id, about)
	);
	const send = useMarketAction(
		() => {
			const body = {
				...sendOfferBody(draft, message, partnerRef, secret, gift),
				taxPercent,
			};
			// What the browser keeps of the attempt leaves out the trade URL's key.
			return attempt.send({ ...body, secret: undefined }, (init) =>
				sendOfferRequest(body, init.idempotencyKey, post)
			);
		},
		{
			onSuccess: () => {
				clear();
				if (onSent) {
					onSent();
				} else {
					router.push("/trading/sent");
				}
			},
			success: () => t("The trade offer was successfully sent."),
		}
	);

	const myBalance = me?.balances;
	const isMine = tab === "mine";
	const locked = lockedAmounts(draft, tab);

	return (
		<div className="space-y-4">
			<OfferSides
				mine={
					<OfferSidePanel
						entries={entriesOf("mine")}
						onClearCredits={() => setAmount("mine", "credits", "")}
						onClearGems={() => setAmount("mine", "gems", "")}
						onRemove={(id) => remove("mine", id)}
						side={draft.mine}
						taxPercent={taxPercent}
						title={t("You")}
						unlisted={unlistedItems(draft.mine.items, myInv.data?.items)}
						user={null}
					/>
				}
				theirs={
					<OfferSidePanel
						entries={entriesOf("theirs")}
						onClearCredits={() => setAmount("theirs", "credits", "")}
						onClearGems={() => setAmount("theirs", "gems", "")}
						onRemove={(id) => remove("theirs", id)}
						side={draft.theirs}
						taxPercent={taxPercent}
						title={partner.name}
						unlisted={unlistedItems(draft.theirs.items, theirInv.data?.items)}
						user={partner}
					/>
				}
			/>
			<div className="flex flex-col gap-2 sm:flex-row sm:items-end">
				<div className="flex-1 space-y-1">
					<Label htmlFor="trade-message">{t("Message")}</Label>
					<Textarea
						id="trade-message"
						maxLength={TRADE_MESSAGE_MAX}
						onChange={(e) => setMessage(e.target.value)}
						placeholder={t("Optional note for your partner")}
						rows={2}
						value={message}
					/>
					{canGift(draft) ? (
						<Label className="flex items-center gap-2 pt-1 font-normal text-sm">
							<Checkbox
								checked={gift}
								disabled={giftRefused !== undefined}
								onCheckedChange={(checked) => setAsGift(checked === true)}
							/>
							{giftRefused
								? t("Not a gift: {name} cannot be given", {
										name: giftRefused.item.name,
									})
								: t('Send as a gift: each item is marked "Gifted by" you')}
						</Label>
					) : null}
				</div>
				<SendOfferButton
					blocker={offerBlocker(draft, t)}
					onSend={() => send.mutate(undefined)}
					// Also once it is out, until the next page shows: a press then
					// would send the same offer again.
					pending={send.isPending || send.isSuccess}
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
