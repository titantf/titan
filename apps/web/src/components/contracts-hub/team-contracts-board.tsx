// The parts of the Team tab (#1251): one card per team contract running on a
// server, and what each difficulty pays. Drawn from plain data, so the
// loading screen uses the same cards.
import {
	type RunningTeamContract,
	TEAM_CONTRACT_NAMES,
	type TeamContractRewardView,
} from "@hype/contracts/team-contracts";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { cn } from "@hype/ui/lib/utils";
import { ClockIcon, GiftIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Countdown } from "@/components/casino/countdown";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { OpenSection } from "@/components/core/open-section";
import { JoinLink } from "@/components/servers/join-link";
import { steamConnectUrl } from "@/lib/steam-connect";

/** The team tags: each ink reads at 4.5:1 on its fill. */
export const TEAM: Record<
	RunningTeamContract["team"],
	{ color: string; ink: string; label: string }
> = {
	blue: {
		color: "var(--accent-blue)",
		ink: "oklch(0.21 0.02 245)",
		label: "BLU",
	},
	both: {
		color: "var(--accent-orange)",
		ink: "oklch(0.21 0.02 245)",
		label: "RED vs BLU",
	},
	red: {
		color: "var(--accent-red)",
		ink: "oklch(0.99 0.004 245)",
		label: "RED",
	},
};

export const DIFFICULTY_NAMES: Record<
	TeamContractRewardView["difficulty"],
	string
> = {
	easy: "Easy",
	epic: "Epic",
	hard: "Hard",
	normal: "Normal",
};

const CHIP =
	"inline-flex h-7 items-center gap-1.5 rounded-md bg-tint pr-2 pl-1.5 font-semibold text-xs tabular-nums";

/** "25% chance of an item", or "A random item" when it is certain. */
const itemText = (percent: number): string =>
	percent >= 100 ? "A random item" : `${percent}% chance of an item`;

/** What every helper of the winning team gets. */
export function TeamRewards({
	reward,
	className,
}: {
	reward: Pick<TeamContractRewardView, "itemPercent" | "xp">;
	className?: string;
}) {
	return (
		<ul
			aria-label="Rewards"
			className={cn("flex flex-wrap gap-1.5", className)}
		>
			<li className={CHIP}>
				<CurrencyAmount
					amount={reward.xp}
					currency="xp"
					iconClassName="size-4"
				/>
			</li>
			<li className={CHIP}>
				<GiftIcon aria-hidden="true" className="size-4" />
				{itemText(reward.itemPercent)}
			</li>
		</ul>
	);
}

function TeamContractCard({ contract }: { contract: RunningTeamContract }) {
	const team = TEAM[contract.team];
	const name = TEAM_CONTRACT_NAMES[contract.kind];
	return (
		<li
			className="flex flex-col overflow-hidden rounded-2xl bg-card"
			style={{ "--kind": team.color, "--kind-ink": team.ink } as CSSProperties}
		>
			<div className="flex items-start justify-between gap-2 px-4">
				<span className="inline-flex h-6 items-center gap-1.5 rounded-b-md bg-(--kind) px-2 font-display font-extrabold text-(--kind-ink) text-[13px] uppercase leading-none tracking-wide">
					<UsersIcon aria-hidden="true" className="size-3.5" />
					{team.label}
				</span>
				<span className="pt-2 font-medium text-muted-foreground text-xs">
					{DIFFICULTY_NAMES[contract.reward.difficulty]}
				</span>
			</div>
			<div className="flex flex-1 flex-col gap-3 px-4 pt-2.5 pb-4">
				<div className="space-y-1">
					<h3 className="text-balance font-display font-extrabold text-xl uppercase leading-[1.05]">
						{name}
					</h3>
					{contract.goal ? <p className="text-sm">{contract.goal}</p> : null}
				</div>
				<TeamRewards className="mt-auto pt-1" reward={contract.reward} />
			</div>
			<div className="flex items-center justify-between gap-3 border-t px-4 py-3">
				<div className="min-w-0 text-sm">
					<p className="truncate font-medium">{contract.server}</p>
					<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
						<ClockIcon aria-hidden="true" className="size-3.5" />
						<Countdown to={contract.endsAt} />
					</p>
				</div>
				<JoinLink
					aria-label={`Join ${contract.server} for ${name}`}
					className={buttonVariants({ size: "sm" })}
					href={steamConnectUrl(contract.connect)}
				>
					Join
				</JoinLink>
			</div>
		</li>
	);
}

/** The running contracts as cards, or what to do while none runs. */
export function TeamContractsBoard({
	contracts,
}: {
	contracts: RunningTeamContract[];
}) {
	if (contracts.length === 0) {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyTitle>No Team Contract is running right now</EmptyTitle>
					<EmptyDescription>
						Servers start them on their own while a match is on. Join one and
						you see it on your screen when it begins.
					</EmptyDescription>
				</EmptyHeader>
				<OpenSection href="/servers">
					<EmptyContent>
						<Link className={buttonVariants({ size: "sm" })} href="/servers">
							Find a server
						</Link>
					</EmptyContent>
				</OpenSection>
			</Empty>
		);
	}
	return (
		<ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
			{contracts.map((contract) => (
				<TeamContractCard
					contract={contract}
					key={`${contract.connect}-${contract.startedAt}`}
				/>
			))}
		</ul>
	);
}
