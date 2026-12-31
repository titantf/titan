"use client";

import {
	COMEBACK_MAX_DAYS,
	COMEBACK_MIN_DAYS,
	COMEBACK_RETURN_DAYS,
} from "@hype/contracts/comeback-codes";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { DicesIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { FilterChips } from "@/components/admin/kit/controls";
import { AmountPicker } from "@/components/admin/pickers/amount-picker";
import type { DurationChoice } from "@/components/admin/pickers/duration";
import { describeDuration } from "@/components/admin/pickers/duration";
import { DurationPicker } from "@/components/admin/pickers/duration-picker";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { CurrencyText } from "@/components/core/currency-amount";
import { LabeledField } from "@/components/core/labeled-field";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";
import { formatViewerDate } from "@/lib/utc";

import { COUPONS_KEY } from "../admin-coupons";
import { toastError } from "../use-api-error";
import {
	AUDIENCE_LABEL,
	buildPromo,
	PROMO_AUDIENCES,
	type PromoAudience,
	type PromoInput,
	REWARD_LABEL,
	REWARD_PRESETS,
	REWARD_TYPES,
	type RewardType,
	randomCode,
	USES_PRESETS,
} from "./grant-rules";

const EMPTY: PromoInput = {
	audience: "everyone",
	awayDays: "",
	code: "",
	comments: "",
	rewardAmount: "",
	rewardType: "gems",
	uses: "1",
	validity: "1m",
};

interface Pending {
	body: Record<string, unknown>;
	validity: DurationChoice;
	what: string;
}

/** Everyone, or (a comeback code) only players who were away for some time. */
function AudienceFields({
	audience,
	awayDays,
	onAudience,
	onAwayDays,
}: {
	audience: PromoAudience;
	awayDays: string;
	onAudience: (value: PromoAudience) => void;
	onAwayDays: (value: string) => void;
}) {
	return (
		<div className="grid gap-5 md:grid-cols-2">
			<fieldset className="space-y-1.5">
				<legend className="mb-1.5 font-medium text-sm">Who can use it</legend>
				<FilterChips
					label="Who can use it"
					onChange={onAudience}
					options={PROMO_AUDIENCES.map((value) => ({
						label: AUDIENCE_LABEL[value],
						value,
					}))}
					value={audience}
				/>
			</fieldset>
			{audience === "returning" ? (
				<LabeledField label="Days away">
					{(id) => (
						<div className="space-y-1.5">
							<Input
								autoComplete="off"
								className="max-w-32 tabular-nums"
								id={id}
								inputMode="numeric"
								maxLength={4}
								onChange={(e) => onAwayDays(e.target.value)}
								value={awayDays}
							/>
							<p className="text-muted-foreground text-xs">
								{COMEBACK_MIN_DAYS} to {COMEBACK_MAX_DAYS}. They can redeem it
								before their first game back or in the {COMEBACK_RETURN_DAYS}{" "}
								days after it, one comeback code per return.
							</p>
						</div>
					)}
				</LabeledField>
			) : null}
		</div>
	);
}

/**
 * "Add promo code": a code (typed or random), a reward picked by type and
 * amount, how long it works and how many times. Confirmed before saving.
 */
export function PromoCodeCard() {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	const [input, setInput] = useState<PromoInput>(EMPTY);
	const [pending, setPending] = useState<Pending | null>(null);
	const [confirming, setConfirming] = useState(false);
	const set = <K extends keyof PromoInput>(key: K, value: PromoInput[K]) =>
		setInput((v) => ({ ...v, [key]: value }));

	const mutation = useMutation({
		mutationFn: ({ body }: Pending) =>
			api.post("/api/commerce/admin/coupons", body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (e) => {
			attempt.settle(e);
			toastError(e);
		},
		onSuccess: (_res, { what }) => {
			attempt.reset();
			setInput(EMPTY);
			queryClient.invalidateQueries({ queryKey: COUPONS_KEY });
			toast.success(`Promo code saved: ${what}`, {
				description: "It is in the list below and in the staff log.",
			});
		},
	});

	const onSubmit = (e: FormEvent) => {
		e.preventDefault();
		const built = buildPromo(input, new Date());
		if ("invalid" in built) {
			toast.error(built.invalid);
			return;
		}
		setPending({
			body: built.body,
			validity: input.validity,
			what: built.what,
		});
		setConfirming(true);
	};

	return (
		<Card>
			<form onSubmit={onSubmit}>
				<CardHeader>
					<CardTitle>Add promo code</CardTitle>
					<CardDescription>
						Players redeem it on the Promotions page.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-5 py-4">
					<LabeledField label="Code">
						{(id) => (
							<div className="flex max-w-sm gap-2">
								<Input
									autoComplete="off"
									className="font-mono"
									id={id}
									maxLength={64}
									onChange={(e) => set("code", e.target.value)}
									value={input.code}
								/>
								<Button
									onClick={() => set("code", randomCode())}
									type="button"
									variant="outline"
								>
									<DicesIcon aria-hidden />
									Random
								</Button>
							</div>
						)}
					</LabeledField>
					<fieldset className="space-y-1.5">
						<legend className="mb-1.5 font-medium text-sm">Reward</legend>
						<FilterChips
							label="Reward"
							onChange={(next: RewardType) =>
								setInput((v) => ({ ...v, rewardAmount: "", rewardType: next }))
							}
							options={REWARD_TYPES.map((t) => ({
								label: REWARD_LABEL[t],
								value: t,
							}))}
							value={input.rewardType}
						/>
					</fieldset>
					<div className="grid gap-5 md:grid-cols-2">
						<AmountPicker
							decimal={input.rewardType === "credits"}
							key={input.rewardType}
							label={
								input.rewardType === "plus"
									? "Titan+ months"
									: REWARD_LABEL[input.rewardType]
							}
							onChange={(value) => set("rewardAmount", value)}
							prefix={input.rewardType === "credits" ? "$" : undefined}
							presets={REWARD_PRESETS[input.rewardType]}
							value={input.rewardAmount}
						/>
						<AmountPicker
							label="Uses"
							onChange={(value) => set("uses", value)}
							presets={USES_PRESETS}
							value={input.uses}
						/>
						<DurationPicker
							label="Works for"
							onChange={(value) => set("validity", value)}
							value={input.validity}
						/>
						<LabeledField label="Note for staff">
							{(id) => (
								<Input
									id={id}
									maxLength={200}
									onChange={(e) => set("comments", e.target.value)}
									value={input.comments}
								/>
							)}
						</LabeledField>
					</div>
					<AudienceFields
						audience={input.audience}
						awayDays={input.awayDays}
						onAudience={(value) => set("audience", value)}
						onAwayDays={(value) => set("awayDays", value)}
					/>
				</CardContent>
				<CardFooter>
					<Button busy={mutation.isPending} type="submit">
						Add promo code
					</Button>
				</CardFooter>
			</form>
			<ConfirmDialog
				body={
					pending ? (
						<div className="space-y-1 rounded-lg bg-tint p-3 text-sm">
							<p className="font-medium">
								<CurrencyText>{pending.what}</CurrencyText>
							</p>
							<p className="text-muted-foreground">
								{describeDuration(
									pending.validity,
									new Date(),
									formatViewerDate
								)}
							</p>
						</div>
					) : null
				}
				confirmLabel="Add promo code"
				description={
					input.audience === "returning"
						? "Returning players with the code can redeem it until it ends or runs out."
						: "Anyone with the code can redeem it until it ends or runs out."
				}
				onConfirm={() => {
					if (pending) {
						mutation.mutate(pending);
					}
				}}
				onOpenChange={setConfirming}
				open={confirming}
				title="Add this promo code?"
			/>
		</Card>
	);
}
