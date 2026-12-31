"use client";

import type {
	ReferralCheckResult,
	ReferralItem,
	ReferralsOverview,
} from "@hype/contracts/referrals";
import { cn } from "@hype/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, CircleSlashIcon, ClockIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { formatPlayTime } from "@/components/commerce/exchange/ledger-format";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { CountStepper } from "@/components/steps/stepper";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";
import { ReferralLink } from "./referral-link";
import { barText, ReferralSteps } from "./referral-steps";
import { UserChip } from "./user-chip";
import { ViewerDate } from "./viewer-date";

const KEY = ["core", "referrals"] as const;

const hours = (seconds: number) => formatPlayTime(seconds);

function Bar({
	value,
	max,
	label,
}: {
	value: number;
	max: number;
	label: string;
}) {
	return (
		<div className="min-w-0 space-y-1">
			<p className="text-muted-foreground text-xs tabular-nums">{label}</p>
			<CountStepper max={max} thin value={value} />
		</div>
	);
}

function Progress({ item }: { item: ReferralItem }) {
	const p = item.progress;
	if (!p) {
		return null;
	}
	return (
		<div className="grid gap-2 sm:grid-cols-2">
			<Bar
				label={`Level ${formatNumberFull(Math.min(p.level, p.minLevel))} of ${formatNumberFull(p.minLevel)}`}
				max={p.minLevel}
				value={p.level}
			/>
			<Bar
				label={`${hours(Math.min(p.playSeconds, p.minPlaySeconds))} of ${hours(p.minPlaySeconds)} played`}
				max={p.minPlaySeconds}
				value={p.playSeconds}
			/>
		</div>
	);
}

const NOT_COUNTED = {
	Icon: CircleSlashIcon,
	label: "Not counted",
	tone: "text-muted-foreground",
} as const;

const STATE = {
	capped: NOT_COUNTED,
	expired: NOT_COUNTED,
	paid: { Icon: CheckIcon, label: "Paid", tone: "text-success" },
	waiting: { Icon: ClockIcon, label: "Waiting", tone: "text-warning" },
} as const;

function StateChip({ item }: { item: ReferralItem }) {
	const { Icon, label, tone } = STATE[item.state];
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center gap-1 rounded-md bg-tint px-1.5 py-0.5 font-medium text-xs",
				tone
			)}
		>
			<Icon aria-hidden="true" className="size-3.5" />
			{label}
		</span>
	);
}

function ReferralRow({ item }: { item: ReferralItem }) {
	return (
		<li className="space-y-2 rounded-lg px-2.5 py-2.5 hover:bg-tint">
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
				{item.user ? (
					<UserChip user={item.user} />
				) : (
					<span className="text-muted-foreground text-sm">
						A player who left
					</span>
				)}
				<div className="flex items-center gap-2 text-muted-foreground text-xs">
					<span>
						Joined <ViewerDate at={item.createdAt} />
					</span>
					<StateChip item={item} />
				</div>
			</div>
			{item.state === "waiting" ? (
				<>
					<Progress item={item} />
					{item.deadline ? (
						<p className="text-muted-foreground text-xs">
							Counts if they get there by <ViewerDate at={item.deadline} />.
						</p>
					) : null}
				</>
			) : null}
			{item.state === "paid" ? (
				<p className="flex items-center gap-1 text-sm tabular-nums">
					<CurrencyAmount
						amount={item.rewardGems}
						currency="gems"
						iconClassName="size-4"
					/>
					each
					{item.paidAt ? (
						<span className="text-muted-foreground">
							, paid <ViewerDate at={item.paidAt} />
						</span>
					) : null}
				</p>
			) : null}
			{item.note ? (
				<p className="text-muted-foreground text-sm">{item.note}</p>
			) : null}
		</li>
	);
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div className="min-w-0 rounded-xl bg-card p-4">
			<p className="truncate font-display font-extrabold text-2xl uppercase tabular-nums leading-none">
				{value}
			</p>
			<p className="mt-1 text-muted-foreground text-sm">{label}</p>
		</div>
	);
}

/** /referrals: the link, how it works, the player's referrals and totals. */
export function ReferralsView({ initial }: { initial: ReferralsOverview }) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const { data, error, refetch } = useQuery({
		initialData: initial,
		queryFn: () => api.get<ReferralsOverview>("/api/core/referrals"),
		queryKey: KEY,
		staleTime: 30_000,
	});
	// A visit settles the viewer's waiting referrals right away (the job does
	// the same every few minutes). Paying happens once on the server whoever
	// asks, so running this on every visit is safe.
	useEffect(() => {
		let cancelled = false;
		api
			.post<ReferralCheckResult>("/api/core/referrals/check")
			.then(async (res) => {
				if (cancelled || res.paid + res.closed === 0) {
					return;
				}
				await Promise.all([
					queryClient.invalidateQueries({ queryKey: KEY }),
					invalidateMe(),
				]);
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [queryClient, invalidateMe]);

	const { rules, totals } = data;
	const left = Math.max(
		0,
		Math.min(
			rules.maxPaidPer30Days - totals.paidLast30Days,
			rules.maxPaidTotal - totals.paid
		)
	);
	const leftText =
		totals.paid >= rules.maxPaidTotal
			? "You got all of them."
			: `${left} left in the current 30 days.`;
	return (
		<PageContainer className="space-y-5">
			<PageHeader
				description={
					<>
						Bring a friend to Titan. When they reach {barText(rules)}, you both
						get <CurrencyAmount amount={rules.rewardGems} currency="gems" />.
					</>
				}
				title="Referrals"
			/>
			<section
				aria-labelledby="referral-link-heading"
				className="space-y-3 rounded-xl bg-brand/15 p-4 sm:p-5"
			>
				<div className="flex flex-wrap items-end justify-between gap-3">
					<h2
						className="font-display font-extrabold text-xl uppercase"
						id="referral-link-heading"
					>
						Your link
					</h2>
					<p className="flex items-center gap-1.5 font-display font-extrabold text-2xl uppercase tabular-nums">
						<Coin3D currency="gems" size={30} />
						<Num value={rules.rewardGems} /> each
					</p>
				</div>
				<ReferralLink code={data.code} />
				<p className="text-sm">
					Up to {rules.maxPaidPer30Days} paid referrals in any 30 days and{" "}
					{rules.maxPaidTotal} in total. {leftText} Referring your own second
					account gets both accounts banned.
				</p>
			</section>
			<ReferralSteps rules={rules} />
			{data.invitedBy ? (
				<section
					aria-labelledby="invited-heading"
					className="rounded-xl bg-card p-4"
				>
					<h2 className="mb-1 font-medium" id="invited-heading">
						Who invited you
					</h2>
					<ul>
						<ReferralRow item={data.invitedBy} />
					</ul>
				</section>
			) : null}
			{data.nameAgainUntil ? (
				<section
					aria-labelledby="name-again-heading"
					className="space-y-1 rounded-xl bg-card p-4"
				>
					<h2 className="font-medium" id="name-again-heading">
						Who else invited you?
					</h2>
					<p className="text-sm">
						The player you said invited you deleted their account, so that
						referral cannot be paid. If another player invited you too, type{" "}
						<code>!invite</code> in game and pick them, or open their invite
						link, by <ViewerDate at={data.nameAgainUntil} />.
					</p>
				</section>
			) : null}
			<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
				<Stat label="Paid" value={<Num value={totals.paid} />} />
				<Stat label="Waiting" value={<Num value={totals.waiting} />} />
				<Stat label="Not counted" value={<Num value={totals.notCounted} />} />
				<Stat
					label="Gems earned"
					value={<CurrencyAmount amount={totals.gemsEarned} currency="gems" />}
				/>
			</div>
			<section aria-labelledby="referrals-heading" className="space-y-2">
				<h2
					className="font-display font-extrabold text-xl uppercase"
					id="referrals-heading"
				>
					Your referrals
				</h2>
				{error ? (
					<QueryError
						error={error}
						onRetry={() => refetch()}
						title="Couldn't refresh your referrals"
					/>
				) : null}
				{data.items.length === 0 ? (
					<p className="rounded-xl bg-card px-4 py-6 text-muted-foreground text-sm">
						Nobody has joined with your invite yet. Send the link above to a
						friend who is new to Titan, or type <code>!invite</code> in game
						while they play with you.
					</p>
				) : (
					<ul className="rounded-xl bg-card p-1.5">
						{data.items.map((item) => (
							<ReferralRow item={item} key={item.id} />
						))}
					</ul>
				)}
			</section>
		</PageContainer>
	);
}
