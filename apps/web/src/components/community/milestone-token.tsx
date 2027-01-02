import {
	CoinsIcon,
	FrameIcon,
	type LucideIcon,
	PackageIcon,
	ShieldIcon,
	TicketIcon,
	TypeIcon,
	ZapIcon,
} from "lucide-react";
import { CreditsIcon } from "@/components/core/currency-icon";

import type { CommunityMilestoneKind } from "./types";

export const KIND_ICONS: Record<CommunityMilestoneKind, LucideIcon> = {
	badge: ShieldIcon,
	boost: ZapIcon,
	credits: CoinsIcon,
	crate: PackageIcon,
	frame: FrameIcon,
	nameStyle: TypeIcon,
	passXp: TicketIcon,
};

/** What a milestone pays, as the picture in its node. */
export function MilestoneToken({ kind }: { kind: CommunityMilestoneKind }) {
	const Icon = KIND_ICONS[kind] ?? CoinsIcon;
	return kind === "credits" ? (
		<CreditsIcon className="size-6 scale-100" />
	) : (
		<Icon className="size-5 text-foreground" strokeWidth={2.4} />
	);
}
