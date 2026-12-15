"use client";

import { Button } from "@hype/ui/components/button";
import { Credits } from "@/components/core/num";
import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";

import type { CodeGate } from "./code-gate";
import {
	type CodeCheck,
	needsCode,
	type ProtectionChoices,
} from "./protection";
import { SAMPLE_SALE } from "./sample-two-step";
import type { VerifyFailure, VerifyRequest } from "./types";

const REASON_NOTE: Record<string, string> = {
	"choice-off": "you switched this check off",
	"just-verified": "you entered a code a moment ago",
	off: "two-step verification is off",
	"under-amount": "the item is worth less than your amount",
};

function SaleSummary({ price }: { price: number }) {
	return (
		<div className="flex items-center gap-3 rounded-xl bg-tint p-3">
			<span
				className="item-frame flex size-14 shrink-0 items-center justify-center overflow-hidden"
				{...itemFrame(SAMPLE_SALE.quality)}
			>
				<ItemImg
					alt={SAMPLE_SALE.name}
					className="p-1"
					image={SAMPLE_SALE.image}
					preview={false}
					quality={SAMPLE_SALE.quality}
					size={56}
				/>
			</span>
			<div className="min-w-0 flex-1 space-y-0.5">
				<p className="truncate font-medium text-sm">{SAMPLE_SALE.name}</p>
				<QualityTag quality={SAMPLE_SALE.quality} />
			</div>
			<p className="font-display font-extrabold text-2xl tabular-nums">
				<Credits cents={price} />
			</p>
		</div>
	);
}

/**
 * Sample page behind the dialog: one item to sell, plus a trade and a
 * withdrawal, so the rules (`needsCode`) can be tried by hand. A real page
 * does the same: ask `needsCode`, open the gate, run the action with the code.
 */
export function PreviewActions({
	gate,
	choices,
	enabled,
	lastVerifiedAt,
	now,
	verify,
}: {
	gate: CodeGate;
	choices: ProtectionChoices;
	enabled: boolean;
	lastVerifiedAt: number | null;
	now: number;
	verify: (request: VerifyRequest) => Promise<VerifyFailure | null>;
}) {
	const attempt = (
		check: CodeCheck,
		done: string,
		ask: { description: string; price?: number; title: string },
		amountCents?: number
	) => {
		const answer = needsCode({
			amountCents,
			check,
			choices,
			enabled,
			lastVerifiedAt,
			now,
		});
		if (!answer.required) {
			toast.success(
				`${done} No code asked: ${REASON_NOTE[answer.reason] ?? answer.reason}.`
			);
			return;
		}
		gate.open({
			description: ask.description,
			run: async (request) => {
				const refused = await verify(request);
				if (!refused) {
					toast.success(done);
				}
				return refused;
			},
			summary: ask.price ? <SaleSummary price={ask.price} /> : undefined,
			title: ask.title,
		});
	};
	const sell = (price: number, worth: number) =>
		attempt(
			"market-sale",
			`Listed for ${formatCredits(price)}.`,
			{
				description: `After this, the item goes on the market for ${formatCredits(price)}. When it sells, it leaves your inventory and the credits are added to your balance.`,
				price,
				title: "Enter your code to list this item",
			},
			worth
		);
	return (
		<section
			aria-labelledby="sample-actions-title"
			className="space-y-4 rounded-xl bg-card p-4 sm:p-5"
		>
			<div className="space-y-1">
				<h2 className="font-semibold text-base" id="sample-actions-title">
					Sell on the market
				</h2>
				<p className="text-muted-foreground text-sm">
					Sample page. The buttons below are protected actions.
				</p>
			</div>
			<SaleSummary price={SAMPLE_SALE.price} />
			<div className="flex flex-wrap gap-2">
				<Button
					onClick={() =>
						sell(
							SAMPLE_SALE.price,
							Math.max(SAMPLE_SALE.price, SAMPLE_SALE.usualPrice)
						)
					}
				>
					List for <Credits cents={SAMPLE_SALE.price} />
				</Button>
				<Button onClick={() => sell(400, 400)} variant="outline">
					List a <Credits cents={400} /> item
				</Button>
				<Button
					onClick={() =>
						attempt("trade", "Trade offer sent.", {
							description:
								"After this, your offer is sent. If the other player accepts, the items change hands and cannot be taken back.",
							title: "Enter your code to send this trade",
						})
					}
					variant="outline"
				>
					Send a trade offer
				</Button>
				<Button
					onClick={() =>
						attempt("withdrawal", "Withdrawal started.", {
							description:
								"After this, the trade bot sends the item to your Steam account. It leaves the site for good.",
							title: "Enter your code to withdraw",
						})
					}
					variant="outline"
				>
					Withdraw to Steam
				</Button>
			</div>
		</section>
	);
}
