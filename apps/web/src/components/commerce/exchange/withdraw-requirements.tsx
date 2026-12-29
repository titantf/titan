"use client";

import { withdrawalRequirementText } from "@hype/contracts/withdrawal-limits";
import type {
	WithdrawalRequirement,
	WithdrawalRequirementsResponse,
} from "@hype/contracts/withdrawal-requirements";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { QueryView } from "@/components/site/query-state";
import { DoneMark } from "@/components/steps/done-mark";
import { CountStepper, DoneStepper } from "@/components/steps/stepper";
import { partSegments } from "@/components/steps/stepper-model";
import { api } from "@/lib/api-client";

/** What the player needs to withdraw, as the server checks it (#1695). */
export function useWithdrawRequirements() {
	return useQuery({
		queryFn: () =>
			api.get<WithdrawalRequirementsResponse>(
				"/api/commerce/exchange/requirements"
			),
		// Under the commerce key: placing an order refreshes the daily limit.
		queryKey: ["commerce", "exchange", "requirements"],
	});
}

/** Refined the player may still withdraw today, to the last scrap. */
export function dailyRoom(data: WithdrawalRequirementsResponse): number {
	const limit = data.requirements.find((r) => r.key === "dailyLimit");
	return Math.max(0, (limit?.need ?? 0) - (limit?.have ?? 0));
}

/** What a player works towards. The other numbers are limits, not a way to go. */
const COUNTED: readonly WithdrawalRequirement["key"][] = [
	"accountAge",
	"level",
	"playtime",
];

/** How far an open requirement is, or null when it is only met or not. */
function countOf({ have, key, need, state }: WithdrawalRequirement) {
	return state === "missing" &&
		COUNTED.includes(key) &&
		have !== null &&
		need !== null
		? { have, need }
		: null;
}

function RequirementRow({
	requirement,
}: {
	requirement: WithdrawalRequirement;
}) {
	const met = requirement.state === "met";
	const { detail, title } = withdrawalRequirementText(requirement);
	const count = countOf(requirement);
	return (
		<li className="space-y-2">
			<div className="flex gap-2.5">
				<DoneMark done={met} />
				<div className="min-w-0 flex-1">
					<p className="font-medium">{title}</p>
					<p className="text-muted-foreground text-xs">{detail}</p>
				</div>
			</div>
			{/* As wide as its column, like the bar over the list (#5267). */}
			{count ? (
				<CountStepper label={title} max={count.need} thin value={count.have} />
			) : null}
		</li>
	);
}

/** The full list as a new player reads it: only the skeleton's layout. */
const SAMPLE_REQUIREMENTS: WithdrawalRequirementsResponse = {
	allowed: false,
	requirements: [
		{ have: null, key: "steam", need: null, state: "met" },
		{ have: 10, key: "level", need: 25, state: "missing" },
		{ have: 5, key: "playtime", need: 10, state: "missing" },
		{ have: 100, key: "accountAge", need: 14, state: "met" },
		{ have: null, key: "titanBan", need: null, state: "met" },
		{ have: null, key: "tradeBan", need: null, state: "met" },
		{ have: null, key: "steamBan", need: null, state: "met" },
		{ have: 0, key: "reputation", need: 0, state: "met" },
		{ have: 0, key: "gems", need: 0, state: "met" },
		{ have: 0, key: "dailyLimit", need: 10, state: "met" },
	],
};

/** Every requirement with a tick, or what is still missing. */
export function WithdrawRequirements({
	query,
	title,
}: {
	query: UseQueryResult<WithdrawalRequirementsResponse>;
	title: string;
}) {
	return (
		<section
			aria-labelledby="withdraw-requirements"
			className="space-y-3 rounded-lg bg-tint p-3 text-sm"
		>
			<h3 className="font-semibold" id="withdraw-requirements">
				{title}
			</h3>
			<QueryView
				data={query.data}
				error={query.error}
				label="Loading what you need to withdraw"
				loading={query.isPending}
				onRetry={query.refetch}
				sample={SAMPLE_REQUIREMENTS}
			>
				{({ requirements }) => (
					<div className="space-y-3">
						<DoneStepper
							segments={partSegments(
								requirements.map((r) => ({
									count: countOf(r),
									done: r.state === "met",
									id: r.key,
								}))
							)}
						/>
						<ul className="grid gap-3 sm:grid-cols-2">
							{requirements.map((r) => (
								<RequirementRow key={r.key} requirement={r} />
							))}
						</ul>
					</div>
				)}
			</QueryView>
		</section>
	);
}
