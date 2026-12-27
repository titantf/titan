import { cn } from "@hype/ui/lib/utils";
import {
	BriefcaseIcon,
	type LucideIcon,
	SwordsIcon,
	TargetIcon,
	TimerIcon,
	TrophyIcon,
	UsersIcon,
} from "lucide-react";
import type { CSSProperties } from "react";

import { StarRow } from "@/components/core/star-row";
import { QualityDot } from "@/components/items/item-image";

import type { ClassTier, ContractKind, HubContract } from "./types";

const DARK_INK = "oklch(0.21 0.02 245)";
const LIGHT_INK = "oklch(0.99 0.004 245)";

/**
 * One colour per kind, the same everywhere on the page: the tab of a card,
 * its bars, its filter chip. The colour never stands alone, the kind is
 * always written next to it. `color` is a fill that takes `ink`; `text` is the
 * same colour as words and stars on a card, 4.5:1 in light and in dark (the
 * `--brand-text` pair of that accent in globals.css).
 */
export const KIND: Record<
	ContractKind,
	{
		color: string;
		Icon: LucideIcon;
		ink: string;
		label: string;
		plural: string;
		text: string;
	}
> = {
	challenge: {
		color: "var(--accent-purple)",
		Icon: TrophyIcon,
		ink: LIGHT_INK,
		label: "Campaign",
		plural: "Campaigns",
		text: "light-dark(oklch(0.548 0.176 305), oklch(0.66 0.19 305))",
	},
	class: {
		color: "var(--accent-red)",
		Icon: SwordsIcon,
		ink: LIGHT_INK,
		label: "Class",
		plural: "Class",
		text: "light-dark(oklch(0.502 0.161 23.5), oklch(0.745 0.127 24.7))",
	},
	job: {
		color: "var(--accent-orange)",
		Icon: BriefcaseIcon,
		ink: DARK_INK,
		label: "Market",
		plural: "Market contracts",
		text: "light-dark(oklch(0.54 0.135 52), oklch(0.74 0.165 52))",
	},
	quest: {
		color: "var(--accent-blue)",
		Icon: TargetIcon,
		ink: DARK_INK,
		label: "Daily",
		plural: "Daily",
		text: "light-dark(oklch(0.528 0.131 256), oklch(0.64 0.161 256))",
	},
	side: {
		color: "var(--accent-green)",
		Icon: TimerIcon,
		ink: DARK_INK,
		label: "Side",
		plural: "Side",
		text: "light-dark(oklch(0.508 0.12 131.9), oklch(0.781 0.129 129.5))",
	},
};

export const TIERS: Record<ClassTier, { name: string; stamp: string }> = {
	grand: { name: "Grand Contract", stamp: "GC" },
	s: { name: "S Class", stamp: "S" },
	ss: { name: "SS Class", stamp: "SS" },
	sss: { name: "SSS Class", stamp: "SSS" },
	year10: { name: "10 Year Contract", stamp: "10Y" },
	year100: { name: "100 Year Contract", stamp: "100Y" },
};

/** `--kind`, `--kind-ink` and `--kind-text` for all inside a card or chip. */
export const kindVars = (kind: ContractKind): CSSProperties =>
	({
		"--kind": KIND[kind].color,
		"--kind-ink": KIND[kind].ink,
		"--kind-text": KIND[kind].text,
	}) as CSSProperties;

/**
 * What a contract is called on its tag: "Market", "Daily", "S Class", or
 * "Team" for a team contract (#1251).
 */
export const kindLabel = (
	c: Pick<HubContract, "kind" | "tier"> & Partial<Pick<HubContract, "team">>
): string => {
	if (c.team) {
		return "Team";
	}
	return c.tier ? TIERS[c.tier].name : KIND[c.kind].label;
};

/**
 * The folder tab at the top of a card. Needs `kindVars` on a parent. A team
 * contract (#1251) reads "Team" with the team icon instead of its kind. A daily
 * contract with a rarity (#193) says it after its kind, in place of "Hard".
 */
export function KindTab({
	contract,
	className,
}: {
	contract: Pick<HubContract, "hard" | "kind" | "rarity" | "team" | "tier">;
	className?: string;
}) {
	const Icon = contract.team ? UsersIcon : KIND[contract.kind].Icon;
	return (
		<span
			className={cn(
				"inline-flex h-6 items-center gap-1.5 rounded-b-md bg-(--kind) px-2 font-display font-extrabold text-(--kind-ink) text-[13px] uppercase leading-none tracking-wide max-[19rem]:h-auto max-[19rem]:py-1",
				className
			)}
		>
			<Icon aria-hidden="true" className="size-3.5" />
			{kindLabel(contract)}
			{contract.hard ? <span>· Hard</span> : null}
			{contract.rarity ? (
				<>
					<QualityDot
						className="ring-(--kind-ink) ring-1"
						quality={contract.rarity}
					/>
					{contract.rarity}
				</>
			) : null}
		</span>
	);
}

/** Difficulty as the in-game stars. */
export function Stars({ level }: { level: number }) {
	if (level <= 0) {
		return null;
	}
	return (
		<StarRow
			className="text-(--kind-text) [--star-gap:1px] [--star:0.75rem]"
			label={`Difficulty ${level} of 5`}
			on={level}
		/>
	);
}
