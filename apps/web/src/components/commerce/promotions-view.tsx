"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useMutation, useQuery } from "@tanstack/react-query";
import { TicketIcon } from "lucide-react";
import { useState } from "react";
import { CurrencyText } from "@/components/core/currency-amount";
import { useBrandReveal } from "@/components/items/brand-cards/brand-card-reveal";
import { codeRewardCard } from "@/components/items/brand-cards/spec";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import { toast } from "@/lib/toast";

import { CreatorCodeCard } from "./creator-code-card";
import { useInvalidateCommerce } from "./hooks";
import type { RedeemHistoryItem } from "./types";
import { toastError } from "./use-api-error";

const CODE_ID = "promo-code";
const RECONNECT = "Reconnect to your current server for changes to apply.";

/** A few redeemed codes, the size of a usual list. Layout only, never shown. */
const SAMPLE_HISTORY: { items: RedeemHistoryItem[] } = {
	items: Array.from({ length: 6 }, (_, index) => ({
		claimedAt: "2026-01-01T00:00:00.000Z",
		code: "WELCOME2026",
		comments: "",
		id: `sample-${index}`,
		legacyId: null,
		reward: "$10.00 credits",
	})),
};

/** promotions.php: redeem a promo / gift card code, and the codes already used. */
export function PromotionsView() {
	const [code, setCode] = useState("");
	const form = useFormErrors();
	const invalidate = useInvalidateCommerce();
	const brandReveal = useBrandReveal();
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () =>
			api.get<{ items: RedeemHistoryItem[] }>(
				"/api/commerce/promotions/history"
			),
		queryKey: ["commerce", "promotions", "history"],
	});
	const redeem = useMutation({
		mutationFn: () =>
			api.post<{ reward: string }>("/api/commerce/promotions/redeem", {
				code: code.trim(),
			}),
		onError: (e) => toastError(e),
		onSuccess: (res) => {
			const card = codeRewardCard(res.reward);
			if (card) {
				// Credit and Titan+ codes turn over as their card.
				brandReveal.reveal({
					line: RECONNECT,
					spec: card.spec,
					title: card.title,
				});
			} else {
				toast.success(`Code redeemed: ${res.reward}`, {
					description: RECONNECT,
				});
			}
			setCode("");
			invalidate();
		},
	});

	return (
		<PageContainer className="max-w-7xl">
			{brandReveal.layer}
			<PageHeader
				description="Enter a promo or gift card code. Capital letters count. What it gives is added to your account at once, and each code works once per account."
				title="Promotions"
			/>
			<div className="max-w-3xl">
				<form
					className="mb-8 space-y-2 rounded-xl bg-card p-4 sm:p-5"
					noValidate
					onSubmit={form.onSubmit(
						() => redeem.mutate(),
						() => ({ [CODE_ID]: code.trim() ? null : "Enter a code first." })
					)}
				>
					<Label htmlFor={CODE_ID}>Code</Label>
					<div className="flex flex-wrap gap-2">
						<Input
							autoCapitalize="off"
							autoComplete="off"
							className="h-11 min-w-0 flex-1 basis-48 text-base tracking-wide"
							id={CODE_ID}
							maxLength={64}
							onChange={(e) => {
								setCode(e.target.value);
								form.clear(CODE_ID);
							}}
							placeholder="For example WELCOME2026"
							spellCheck={false}
							value={code}
							{...form.invalid(CODE_ID)}
						/>
						<Button busy={redeem.isPending} className="h-11" type="submit">
							<TicketIcon />
							{redeem.isPending ? "Redeeming" : "Redeem code"}
						</Button>
					</div>
					{form.error(CODE_ID)}
				</form>
				<CreatorCodeCard />
				<section aria-labelledby="your-codes-heading" className="space-y-2">
					<h2
						className="font-display font-extrabold text-xl uppercase"
						id="your-codes-heading"
					>
						Your codes
					</h2>
					<QueryView
						data={data}
						empty={
							<p className="rounded-xl bg-card px-4 py-6 text-muted-foreground text-sm">
								You have not redeemed a code yet. Once you redeem one, it is
								listed here with what it gave you.
							</p>
						}
						error={error}
						errorTitle="Couldn't load your codes"
						isEmpty={(history) => history.items.length === 0}
						label="Loading your codes"
						loading={isPending}
						onRetry={() => refetch()}
						sample={SAMPLE_HISTORY}
					>
						{(history) => (
							<ul className="rounded-xl bg-card p-1.5">
								{history.items.map((r) => (
									<li
										className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg px-2.5 py-2 hover:bg-tint"
										key={r.id}
									>
										<div className="min-w-0">
											<p className="truncate font-medium text-sm tracking-wide">
												{r.code || "Code no longer listed"}
											</p>
											<p className="text-muted-foreground text-xs">
												Redeemed {formatDate(r.claimedAt)}
												{r.comments ? `. ${r.comments}` : ""}
											</p>
										</div>
										<p className="shrink-0 font-display font-extrabold text-lg text-success uppercase tabular-nums">
											{r.reward ? (
												<>
													+ <CurrencyText>{r.reward}</CurrencyText>
												</>
											) : (
												"Reward not recorded"
											)}
										</p>
									</li>
								))}
							</ul>
						)}
					</QueryView>
				</section>
			</div>
		</PageContainer>
	);
}
