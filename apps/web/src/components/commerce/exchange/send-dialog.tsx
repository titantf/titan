"use client";

import { TRADE_MESSAGE_MAX } from "@hype/contracts/market-limits";
import { dollarInputToCents } from "@hype/contracts/money";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { RecipientPicker } from "@/components/commerce/recipient-picker";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { CreditsIcon, GemsIcon } from "@/components/core/currency-icon";
import type { PickerItem } from "@/components/items/picker/model";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { countLabel, formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";
import { useInvalidateCommerce } from "../hooks";
import type { Recipient } from "../types";
import { toastError } from "../use-api-error";
import { SendItems } from "./send-items";
import type { GiftSetting } from "./types";

const SECRET_ONLY = /^[0-9a-zA-Z]{6,64}$/;
const DIGITS = /^\d+$/;
/** Refusals about a picked item: the list that is loaded is out of date. */
const ITEM_REFUSALS = new Set([
	"ITEM_ON_HOLD",
	"ITEM_UNAVAILABLE",
	"NOT_TRADABLE",
]);

/** The secret of a pasted Titan trade link (or the bare secret itself). */
export function tradeSecretOf(input: string): string {
	const text = input.trim();
	if (SECRET_ONLY.test(text)) {
		return text;
	}
	try {
		return new URL(text, "https://titan.tf").searchParams.get("secret") ?? "";
	} catch {
		return "";
	}
}

/** What is wrong with the credits field, if anything (`cents` null: unreadable). */
function creditsErrorOf(
	cents: number | null,
	have: number,
	nothing: boolean
): string | null {
	if (cents === null) {
		return "Enter an amount like 12.50.";
	}
	if (cents > have) {
		return `You have ${formatCredits(have, { unit: true })}.`;
	}
	return nothing ? "Add credits, gems or at least one item." : null;
}

/** What is wrong with the gems field, if anything. */
function gemsErrorOf(
	gems: string,
	gemCount: number,
	have: number
): string | null {
	if (gems.trim() && !DIGITS.test(gems.trim())) {
		return "Enter a whole number of gems.";
	}
	return gemCount > have ? `You have ${countLabel(have, "gem")}.` : null;
}

/** What is wrong with the recipient, if anything (`checked`: their gift setting is known). */
function recipientErrorOf(
	recipient: Recipient | null,
	myId: string | undefined,
	checked: boolean
): string | null {
	if (!recipient) {
		return "Pick who to send to.";
	}
	if (recipient.id === myId) {
		return "You cannot send to yourself.";
	}
	return checked
		? null
		: "Still checking whether they take gifts. Try again in a moment.";
}

const IDS = {
	credits: "send-credits",
	gems: "send-gems",
	link: "send-link",
	recipient: "send-recipient",
} as const;

/**
 * "Send": credits, gems and items to another player, as a trade offer that
 * asks for nothing. The receiver must accept it; until then nothing leaves
 * the sender's account. There is no direct transfer.
 */
export function SendDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const { data: me } = useMe();
	const queryClient = useQueryClient();
	const invalidateCommerce = useInvalidateCommerce();
	const form = useFormErrors();
	const attempt = useAttemptKey();
	const [recipient, setRecipient] = useState<Recipient | null>(null);
	const [link, setLink] = useState("");
	const [credits, setCredits] = useState("");
	const [gems, setGems] = useState("");
	const [items, setItems] = useState<PickerItem[]>([]);
	const [note, setNote] = useState("");

	const setting = useQuery({
		enabled: Boolean(recipient),
		queryFn: () =>
			api.get<GiftSetting>(`/api/commerce/gift-setting/${recipient?.id}`),
		queryKey: ["commerce", "gift-setting", recipient?.id],
		staleTime: 30_000,
	});
	const needsLink = Boolean(recipient) && setting.data?.openGifts === false;
	const balance = me?.balances;
	const cents = credits.trim() ? dollarInputToCents(credits) : 0;
	const gemCount = gems.trim() ? Number(gems) : 0;

	const reset = () => {
		setRecipient(null);
		setLink("");
		setCredits("");
		setGems("");
		setItems([]);
		setNote("");
	};

	const send = useMutation({
		meta: { refreshed: true },
		mutationFn: () => {
			const body = {
				message: note,
				myCredits: (cents ?? 0) / 100,
				myGems: gemCount,
				myItems: items.map(({ id }) => id),
				partner: recipient?.id ?? "",
				secret: needsLink ? tradeSecretOf(link) : "",
			};
			return api.post<{ id: string }>("/api/market/trades", body, {
				idempotencyKey: attempt.keyFor(body),
			});
		},
		onError: (error) => {
			attempt.settle(error);
			if (error instanceof ApiError && error.code === "SECRET_MISMATCH") {
				// The setting was switched off, or the pasted link is not theirs.
				queryClient.invalidateQueries({
					queryKey: ["commerce", "gift-setting", recipient?.id],
				});
				toast.error(
					`That trade link does not match ${recipient?.name ?? "this player"}. Ask them for a fresh one.`
				);
				return;
			}
			if (error instanceof ApiError && ITEM_REFUSALS.has(error.code)) {
				// Load the items again: SendItems then names the ones that cannot go.
				queryClient.invalidateQueries({
					queryKey: [...MARKET_KEY, "inventory"],
				});
			}
			toastError(error);
		},
		onSuccess: () => {
			attempt.reset();
			toast.success(
				`Offer sent. ${recipient?.name ?? "The player"} has to accept it before anything moves.`
			);
			reset();
			onOpenChange(false);
			invalidateCommerce();
			queryClient.invalidateQueries({ queryKey: MARKET_KEY });
		},
	});

	const validate = () => {
		const nothing = !(cents || gemCount || items.length);
		return {
			[IDS.credits]: creditsErrorOf(cents, balance?.credits ?? 0, nothing),
			[IDS.gems]: gemsErrorOf(gems, gemCount, balance?.gems ?? 0),
			[IDS.link]:
				needsLink && !tradeSecretOf(link)
					? "Paste the trade link they gave you."
					: null,
			[IDS.recipient]: recipientErrorOf(
				recipient,
				me?.user.id,
				Boolean(setting.data)
			),
		};
	};

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(() => send.mutate(), validate)}
				>
					<DialogHeader>
						<DialogTitle>Send to a player</DialogTitle>
						<DialogDescription>
							This opens a trade offer that asks for nothing in return. Nothing
							leaves your account until they accept it.
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-1.5">
						<p className="font-medium text-sm">To</p>
						<div
							className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
							id={IDS.recipient}
							tabIndex={-1}
						>
							<RecipientPicker
								onChange={(next) => {
									setRecipient(next);
									setLink("");
									form.clear(IDS.recipient);
								}}
								value={recipient}
							/>
						</div>
						{form.error(IDS.recipient)}
						{recipient && setting.data?.openGifts ? (
							<p className="text-muted-foreground text-xs">
								{recipient.name} takes gifts from anyone, so no trade link is
								needed.
							</p>
						) : null}
						{recipient && setting.error ? (
							<p className="text-destructive text-xs" role="alert">
								Couldn't check whether {recipient.name} takes gifts.{" "}
								<button
									className="underline underline-offset-2"
									onClick={() => setting.refetch()}
									type="button"
								>
									Try again
								</button>
							</p>
						) : null}
					</div>

					{needsLink ? (
						<div className="space-y-1.5">
							<Label htmlFor={IDS.link}>Their trade link</Label>
							<Input
								id={IDS.link}
								onChange={(e) => {
									setLink(e.target.value);
									form.clear(IDS.link);
								}}
								placeholder="https://titan.tf/trading/new?partner=…&secret=…"
								value={link}
								{...form.invalid(IDS.link)}
							/>
							{form.error(IDS.link)}
							<p className="text-muted-foreground text-xs">
								{recipient?.name} has not switched on gifts from anyone. Ask
								them for their trade link (Trading page, "Copy trade URL") and
								paste it here.
							</p>
						</div>
					) : null}

					<div className="grid gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<Label htmlFor={IDS.credits}>
								<CreditsIcon className="size-3.5" />
								Credits ($)
							</Label>
							<Input
								id={IDS.credits}
								inputMode="decimal"
								onChange={(e) => {
									setCredits(e.target.value);
									form.clear(IDS.credits);
								}}
								placeholder="0.00"
								value={credits}
								{...form.invalid(IDS.credits)}
							/>
							{form.error(IDS.credits)}
							<p className="text-muted-foreground text-xs tabular-nums">
								You have{" "}
								<CurrencyAmount
									amount={balance?.credits ?? 0}
									currency="credits"
								/>
							</p>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor={IDS.gems}>
								<GemsIcon className="size-3.5" />
								Gems
							</Label>
							<Input
								id={IDS.gems}
								inputMode="numeric"
								onChange={(e) => {
									setGems(e.target.value);
									form.clear(IDS.gems);
									form.clear(IDS.credits);
								}}
								placeholder="0"
								value={gems}
								{...form.invalid(IDS.gems)}
							/>
							{form.error(IDS.gems)}
							<p className="text-muted-foreground text-xs tabular-nums">
								You have{" "}
								<CurrencyAmount amount={balance?.gems ?? 0} currency="gems" />
							</p>
						</div>
					</div>

					<SendItems
						onChange={(next) => {
							setItems(next);
							form.clear(IDS.credits);
						}}
						selected={items}
					/>

					<div className="space-y-1.5">
						<Label htmlFor="send-note">Note</Label>
						<Textarea
							id="send-note"
							maxLength={TRADE_MESSAGE_MAX}
							onChange={(e) => setNote(e.target.value)}
							placeholder="Optional message for them"
							rows={2}
							value={note}
						/>
					</div>

					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={send.isPending} type="submit">
							{send.isPending
								? "Sending"
								: `Send offer${recipient ? ` to ${recipient.name}` : ""}`}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
