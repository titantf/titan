import {
	BIRTHDAY_NOTICE_TYPES,
	type BirthdayNoticeType,
} from "@hype/contracts/birthday-gifts";
import { cn } from "@hype/ui/lib/utils";
import { GiftIcon, type LucideIcon, PackageOpenIcon } from "lucide-react";

import { CakeGlyph } from "@/components/birthday/birthday-badge";

/** True for the three birthday notification types (category `items`). */
export const isBirthdayNotice = (type: string): type is BirthdayNoticeType =>
	(BIRTHDAY_NOTICE_TYPES as readonly string[]).includes(type);

/**
 * The icon of a birthday notification, in place of its category's icon: the
 * badge's cake for a friend's birthday, a present for a gift that arrived,
 * an open box for a gift that was unwrapped. Sized and coloured by the
 * caller like a lucide icon. Decoration only.
 */
export function BirthdayNoticeIcon({
	type,
	className,
}: {
	type: BirthdayNoticeType;
	className?: string;
}) {
	if (type === "birthday.alert") {
		return <CakeGlyph className={cn("shrink-0", className)} />;
	}
	const Icon = type === "birthday.gift_opened" ? PackageOpenIcon : GiftIcon;
	return <Icon aria-hidden="true" className={className} />;
}

/**
 * A notification's icon: the birthday one for the birthday types, the
 * category's icon (`fallback`) for everything else.
 */
export function NotificationTypeIcon({
	type,
	fallback: Fallback,
	className,
}: {
	type: string;
	fallback: LucideIcon;
	className?: string;
}) {
	return isBirthdayNotice(type) ? (
		<BirthdayNoticeIcon className={className} type={type} />
	) : (
		<Fallback className={className} />
	);
}
