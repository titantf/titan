import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import {
	CheckIcon,
	CoinsIcon,
	FrameIcon,
	PackageIcon,
	ShieldIcon,
	TicketIcon,
	TypeIcon,
	ZapIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";

import type { CommunityMilestone, CommunityMilestoneKind } from "./types";

export const KIND_ICONS: Record<CommunityMilestoneKind, LucideIcon> = {
	badge: ShieldIcon,
	boost: ZapIcon,
	credits: CoinsIcon,
	crate: PackageIcon,
	frame: FrameIcon,
	nameStyle: TypeIcon,
	passXp: TicketIcon,
};

export type TokenState = "reached" | "next" | "ahead";

/**
 * A milestone as a stamped token: a ring (hazard stripes for the server
 * boost, hot copper for stretch) around a face with the reward's icon.
 * Reached tokens are lit gold, tilted like a stamp and carry a tick; the next
 * one pulses. While `stamp` is set the token slams down once, `delay` ms in.
 * Styles: `.cg-token` in community.css.
 */
export function MilestoneToken({
	milestone,
	state,
	stamp,
	delay = 0,
	className,
	style,
}: {
	milestone: CommunityMilestone;
	state: TokenState;
	stamp?: boolean;
	delay?: number;
	className?: string;
	style?: CSSProperties;
}) {
	const Icon = KIND_ICONS[milestone.kind] ?? CoinsIcon;
	return (
		<span
			aria-hidden="true"
			className={cn("cg-token", className)}
			data-boost={milestone.kind === "boost" ? "" : undefined}
			data-stamp={stamp && state === "reached" ? "" : undefined}
			data-state={state}
			data-stretch={milestone.stretch ? "" : undefined}
			style={{ ...style, "--cg-stamp-delay": `${delay}ms` } as CSSProperties}
		>
			<span className="cg-token-face">
				{milestone.kind === "credits" ? (
					<CreditsIcon className="cg-token-icon size-1/2 scale-100" />
				) : (
					<Icon className="cg-token-icon" strokeWidth={2.4} />
				)}
			</span>
			{state === "reached" ? (
				<span className="cg-token-tick">
					<CheckIcon strokeWidth={3.5} />
				</span>
			) : null}
		</span>
	);
}

/** A token's state on a meter. */
export function tokenState(
	m: CommunityMilestone,
	next: CommunityMilestone | null
): TokenState {
	if (m.reached) {
		return "reached";
	}
	return next && next.percent === m.percent ? "next" : "ahead";
}
