"use client";

import type {
	BotPayoutRow,
	BotPayoutState,
} from "@hype/contracts/bot-exchange";
import { unmetRequirementsText } from "@hype/contracts/withdrawal-limits";
import type { MetalLookup } from "@hype/contracts/withdrawal-requirements";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { TableRow } from "@hype/ui/components/table";
import type { ReactNode } from "react";
import { StackCell } from "@/components/admin/kit/stack-table";
import {
	LOOKUP_NOTE_LABEL,
	METAL_STILL_THERE,
	MetalTradeText,
	openTrades,
} from "@/components/commerce/metal-trades";
import { ItemNames } from "@/components/commerce/withdraw/item-strip";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { itemsLabel } from "../panel/view";
import { PlayerName } from "./admin-cells";
import { canApprove, canTakeBack } from "./admin-rules";
import { SettleDebt } from "./settle-debt";

const STATE: Record<BotPayoutState, string> = {
	approved: "handed to the bot",
	done: "delivered",
	returned: "gems returned",
	reversed: "reversed on Steam",
	review: "needs staff",
	sending: "sending",
	sent: "offer sent",
};

/** A person has to look at it. */
const NEEDS_STAFF = new Set<BotPayoutState>(["reversed", "review"]);

/** What the player owes from payments that were taken back, or null. */
function owedAmounts({ credits, gems }: BotPayoutRow["owed"]): ReactNode {
	if (credits <= 0 && gems <= 0) {
		return null;
	}
	return (
		<>
			{credits > 0 ? (
				<CurrencyAmount amount={credits} currency="credits" />
			) : null}
			{credits > 0 && gems > 0 ? " and " : null}
			{gems > 0 ? <CurrencyAmount amount={gems} currency="gems" /> : null}
		</>
	);
}

/** The requirements that are not met or not checked, as one line, or null. */
const missingText = (row: BotPayoutRow): string | null =>
	row.missing.length > 0 ? unmetRequirementsText(row.missing) : null;

/** Only Steam's answer is open: the bot asks again before it sends. */
const onlyUnchecked = (row: BotPayoutRow): boolean =>
	row.missing.every((r) => r.state === "unknown");

function PlayerFlags({ row }: { row: BotPayoutRow }) {
	const owed = owedAmounts(row.owed);
	const missing = missingText(row);
	return (
		<>
			{row.banned ? <Badge variant="destructive">banned</Badge> : null}
			{owed ? (
				<div className="text-destructive text-xs">owes {owed}</div>
			) : null}
			{row.owed.credits > 0 ? (
				<SettleDebt currency="credits" userId={row.userId} />
			) : null}
			{row.owed.gems > 0 ? (
				<SettleDebt currency="gems" userId={row.userId} />
			) : null}
			{missing ? (
				<div className="max-w-60 whitespace-normal text-destructive text-xs">
					not met: {missing}
				</div>
			) : null}
			{row.metalTrades.map((t) => (
				<div className="max-w-60" key={t.orderId}>
					<MetalTradeText trade={t} />
				</div>
			))}
			{row.steamCheckedAt ? (
				<div className="text-muted-foreground text-xs">
					Steam bans checked <RelativeTime date={row.steamCheckedAt} />
				</div>
			) : null}
		</>
	);
}

function BotState({ row }: { row: BotPayoutRow }) {
	return (
		<>
			{row.state ? (
				<Badge
					variant={
						NEEDS_STAFF.has(row.state) || row.noEndSince
							? "destructive"
							: "secondary"
					}
				>
					{STATE[row.state]}
				</Badge>
			) : (
				<span className="text-muted-foreground">by hand</span>
			)}
			{row.reason ? (
				<div className="text-muted-foreground text-xs">{row.reason}</div>
			) : null}
			{row.reason === "REQUIREMENTS" && row.missing.length === 0 ? (
				<div className="max-w-60 whitespace-normal text-xs">
					Nothing is missing by the last check. It can go to the bot again.
				</div>
			) : null}
			{row.noEndSince ? (
				<div className="max-w-60 whitespace-normal text-xs">
					The player accepted <RelativeTime date={row.noEndSince} />, and Steam
					still shows no end of the trade. Look at it on Steam: the items may
					still arrive. Take it back only when it is stuck.
				</div>
			) : null}
			{row.steamWaitSince ? (
				<div className="max-w-60 whitespace-normal text-xs">
					Steam has not answered about the player's bans (first asked{" "}
					<RelativeTime date={row.steamWaitSince} />
					). The bot asks again and sends nothing until then.
				</div>
			) : null}
			{row.steamCheck ? (
				<div className="max-w-60 whitespace-normal text-xs">
					Check the bot's sent offers on Steam, then close it from the orders
					page.
				</div>
			) : null}
		</>
	);
}

/** "5 Refined Metal", or "3 TF2 items" the player picked (#524). */
const goodsLabel = (row: BotPayoutRow): string =>
	row.items.length > 0
		? countLabel(row.items.length, "TF2 item")
		: itemsLabel("refined", row.refined);

/** What staff should know about the player before the bot sends the goods. */
function approveText(row: BotPayoutRow): ReactNode {
	const owed = owedAmounts(row.owed);
	const missing = missingText(row);
	const toLookUp = openTrades(row.metalTrades);
	return (
		<>
			{row.banned ? "This player is banned. " : null}
			{missing
				? `Not met: ${missing}. ${onlyUnchecked(row) ? "The bot asks Steam again and waits until it answers. " : "The bot will not send it and it comes back to staff. "}`
				: null}
			{owed ? <>This player owes {owed}. </> : null}
			{toLookUp.length > 0
				? `Staff confirmed a metal trade of this player by hand (order ${toLookUp.map((t) => t.orderId).join(", ")}). Approve only if somebody who can open the account saw on Steam that the metal is still there. `
				: null}
			The bot sends {row.items.length > 0 ? "these items" : "this metal"} to the
			player's trade link. Staff still confirm the offer in the Steam app.
		</>
	);
}

/** Asks for what Steam showed when a metal trade waits for a look (the server insists). */
function ApproveButton({
	busy,
	onApprove,
	row,
}: {
	busy: boolean;
	onApprove: (lookup?: MetalLookup) => Promise<unknown>;
	row: BotPayoutRow;
}) {
	const metalStillThere = openTrades(row.metalTrades).map((t) => t.orderId);
	const text = {
		confirmLabel: "Let the bot send it",
		description: approveText(row),
		title: `Send ${goodsLabel(row)} to ${row.name || row.steamId}?`,
	};
	return metalStillThere.length > 0 ? (
		<ReasonDialog
			{...text}
			emptyError="Write down who looked, and what Steam showed."
			label={LOOKUP_NOTE_LABEL}
			onConfirm={(lookupNote) => onApprove({ lookupNote, metalStillThere })}
			tick={METAL_STILL_THERE}
			trigger={<Button busy={busy} size="sm" variant="outline" />}
		>
			Approve
		</ReasonDialog>
	) : (
		<ConfirmButton
			{...text}
			busy={busy}
			onConfirm={() => {
				// What went wrong is said by the request itself.
				onApprove().catch(() => undefined);
			}}
		>
			Approve
		</ConfirmButton>
	);
}

export function PayoutRow({
	busy,
	enabled,
	onApprove,
	onTakeBack,
	row,
}: {
	busy: boolean;
	enabled: boolean;
	onApprove: (lookup?: MetalLookup) => Promise<unknown>;
	onTakeBack: () => void;
	row: BotPayoutRow;
}) {
	return (
		<TableRow>
			<StackCell className="text-muted-foreground" label="Ordered">
				<RelativeTime date={row.date} />
			</StackCell>
			<StackCell lead>
				<PlayerName name={row.name} steamId={row.steamId} userId={row.userId} />
				<PlayerFlags row={row} />
			</StackCell>
			<StackCell className="tabular-nums" label="Metal">
				{goodsLabel(row)}
				<ItemNames items={row.items} />
			</StackCell>
			<StackCell label="Bot">
				<BotState row={row} />
			</StackCell>
			<StackCell className="font-mono text-xs" label="Trade offer">
				{row.offerIds.length > 0
					? row.offerIds.map((id) => <div key={id}>{id}</div>)
					: "none"}
			</StackCell>
			<StackCell className="space-x-1 text-right">
				{canApprove(row, enabled) ? (
					<ApproveButton busy={busy} onApprove={onApprove} row={row} />
				) : null}
				{canTakeBack(row) ? (
					<ConfirmButton
						busy={busy}
						confirmLabel="Take back"
						description="The withdrawal goes back to staff. The player's gems stay spent until it is delivered or refunded."
						onConfirm={onTakeBack}
						title="Take this withdrawal back from the bot?"
						variant="outline"
					>
						Take back
					</ConfirmButton>
				) : null}
			</StackCell>
		</TableRow>
	);
}
