"use client";

import type {
	ReferralCheckResult,
	ReferralItem,
	ReferralRules,
	ReferralsOverview,
} from "@hype/contracts/referrals";
import { cn } from "@hype/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, CircleSlashIcon, ClockIcon } from "lucide-react";
import { useEffect } from "react";

import { formatPlayTime } from "@/components/commerce/exchange/ledger-format";
import { GemsIcon } from "@/components/core/currency-icon";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatDate, formatNumber } from "@/lib/format";

import { ReferralLink } from "./referral-link";
import { UserChip } from "./user-chip";

const KEY = ["core", "referrals"] as const;

const hours = (seconds: number) => formatPlayTime(seconds);

/** "level 5 and 2 h of play" with the server's numbers. */
const barText = (rules: ReferralRules) =>
	`level ${rules.minLevel} and ${hours(rules.minPlaySeconds)} of play on Titan servers`;

function Bar({
	value,
	max,
	label,
}: {
	value: number;
	max: number;
	label: string;
}) {
	const pct = Math.min(100, Math.round((value / Math.max(1, max)) * 100));
	return (
		<div className="min-w-0 space-y-1">
			<p className="text-muted-foreground text-xs tabular-nums">{label}</p>
			<div
				aria-hidden="true"
				className="bg-tint-strong h-1.5 overflow-hidden rounded-full"
			>
				<div
					className={cn(
						"h-full rounded-full",
						pct >= 100 ? "bg-success" : "bg-brand"
					)}
					style={{ width: `${pct}%` }}
				/>
			</div>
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
				label={`Level ${Math.min(p.level, p.minLevel)} of ${p.minLevel}`}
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
				"bg-tint inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium",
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
		<li className="hover:bg-tint space-y-2 rounded-lg px-2.5 py-2.5">
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
				{item.user ? (
					<UserChip showLevel user={item.user} />
				) : (
					<span className="text-muted-foreground text-sm">
						A player who left
					</span>
				)}
				<div className="text-muted-foreground flex items-center gap-2 text-xs">
					<span>Joined {formatDate(item.createdAt)}</span>
					<StateChip item={item} />
				</div>
			</div>
			{item.state === "waiting" ? (
				<>
					<Progress item={item} />
					{item.deadline ? (
						<p className="text-muted-foreground text-xs">
							Counts if they get there by {formatDate(item.deadline)}.
						</p>
					) : null}
				</>
			) : null}
			{item.state === "paid" ? (
				<p className="flex items-center gap-1 text-sm tabular-nums">
					<GemsIcon className="size-4" />
					{formatNumber(item.rewardGems)} gems each
					{item.paidAt ? (
						<span className="text-muted-foreground">
							, paid {formatDate(item.paidAt)}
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

function Stat({ label, value }: { label: string; value: string }) {
	return (
		<div className="bg-card min-w-0 rounded-xl p-4">
			<p className="font-display truncate text-2xl leading-none font-extrabold uppercase tabular-nums">
				{value}
			</p>
			<p className="text-muted-foreground mt-1 text-sm">{label}</p>
		</div>
	);
}

function Steps({ rules }: { rules: ReferralRules }) {
	const steps = [
		{
			text: "They have to open it before they sign in for the first time. It only works for new accounts.",
			title: "Share your link",
		},
		{
			text: `Your friend reaches ${barText(rules)} within ${rules.qualifyDays} days. Idle time does not count.`,
			title: "They play",
		},
		{
			text: `${formatNumber(rules.rewardGems)} gems for you and ${formatNumber(rules.rewardGems)} for them, added by themselves.`,
			title: "You both get gems",
		},
	];
	return (
		<ol className="grid gap-3 md:grid-cols-3">
			{steps.map((step, i) => (
				<li className="bg-card rounded-xl p-4" key={step.title}>
					<p className="font-display text-brand-text text-sm font-extrabold uppercase">
						Step {i + 1}
					</p>
					<p className="font-medium">{step.title}</p>
					<p className="text-muted-foreground mt-1 text-sm">{step.text}</p>
				</li>
			))}
		</ol>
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
	const left = Math.max(0, rules.maxPaidPer30Days - totals.paidLast30Days);
	return (
		<PageContainer className="space-y-5">
			<PageHeader
				description={`Bring a friend to Titan. When they reach ${barText(rules)}, you both get ${formatNumber(rules.rewardGems)} gems.`}
				title="Referrals"
			/>
			<section
				aria-labelledby="referral-link-heading"
				className="bg-brand/15 space-y-3 rounded-xl p-4 sm:p-5"
			>
				<div className="flex flex-wrap items-end justify-between gap-3">
					<h2
						className="font-display text-xl font-extrabold uppercase"
						id="referral-link-heading"
					>
						Your link
					</h2>
					<p className="font-display flex items-center gap-1.5 text-2xl font-extrabold uppercase tabular-nums">
						<GemsIcon className="size-6" />
						{formatNumber(rules.rewardGems)} each
					</p>
				</div>
				<ReferralLink code={data.code} />
				<p className="text-sm">
					Up to {rules.maxPaidPer30Days} paid referrals in any 30 days and{" "}
					{rules.maxPaidTotal} in total. {left} left in the current 30 days.
					Referring your own second account gets both accounts banned.
				</p>
			</section>
			<Steps rules={rules} />
			{data.invitedBy ? (
				<section
					aria-labelledby="invited-heading"
					className="bg-card rounded-xl p-4"
				>
					<h2 className="mb-1 font-medium" id="invited-heading">
						You joined through a referral
					</h2>
					<ul>
						<ReferralRow item={data.invitedBy} />
					</ul>
				</section>
			) : null}
			<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
				<Stat label="Paid" value={formatNumber(totals.paid)} />
				<Stat label="Waiting" value={formatNumber(totals.waiting)} />
				<Stat label="Not counted" value={formatNumber(totals.notCounted)} />
				<Stat label="Gems earned" value={formatNumber(totals.gemsEarned)} />
			</div>
			<section aria-labelledby="referrals-heading" className="space-y-2">
				<h2
					className="font-display text-xl font-extrabold uppercase"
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
					<p className="bg-card text-muted-foreground rounded-xl px-4 py-6 text-sm">
						Nobody has joined through your link yet. Copy it above and send it
						to a friend who has never signed in to Titan.
					</p>
				) : (
					<ul className="bg-card rounded-xl p-1.5">
						{data.items.map((item) => (
							<ReferralRow item={item} key={item.id} />
						))}
					</ul>
				)}
			</section>
		</PageContainer>
	);
}
