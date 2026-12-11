import type { LucideIcon } from "lucide-react";
import {
	BombIcon,
	BoxIcon,
	CheckCircle2Icon,
	ChevronsUpIcon,
	FlameIcon,
	GiftIcon,
	HandHeartIcon,
	HeartIcon,
	KeyRoundIcon,
	ListIcon,
	NewspaperIcon,
	SwordsIcon,
	TicketIcon,
	UnlockIcon,
	UsersIcon,
	XCircleIcon,
} from "lucide-react";

import type { SystemIcon as SystemIconName } from "./types";

const ICONS: Record<SystemIconName, LucideIcon> = {
	bomb: BombIcon,
	box: BoxIcon,
	check: CheckCircle2Icon,
	donate: HandHeartIcon,
	explode: XCircleIcon,
	fist: SwordsIcon,
	gift: GiftIcon,
	heart: HeartIcon,
	key: KeyRoundIcon,
	list: ListIcon,
	newspaper: NewspaperIcon,
	plus: ChevronsUpIcon,
	raid: FlameIcon,
	ticket: TicketIcon,
	unlock: UnlockIcon,
	users: UsersIcon,
};

export function SystemIcon({
	name,
	className,
}: {
	name: SystemIconName;
	className?: string;
}) {
	const Icon = ICONS[name] ?? NewspaperIcon;
	return <Icon className={className} />;
}
