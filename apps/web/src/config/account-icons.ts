import { RELEASES_URL } from "@hype/contracts/release-notes";
import {
	BookOpenIcon,
	CircleHelpIcon,
	CreditCardIcon,
	DatabaseIcon,
	FileTextIcon,
	FlagIcon,
	Gamepad2Icon,
	GiftIcon,
	HeartHandshakeIcon,
	HistoryIcon,
	InfoIcon,
	LifeBuoyIcon,
	Link2Icon,
	LockIcon,
	type LucideIcon,
	MessageCircleIcon,
	MonitorSmartphoneIcon,
	PaintbrushIcon,
	PaletteIcon,
	ScrollTextIcon,
	SettingsIcon,
	ShieldCheckIcon,
	SparklesIcon,
	TerminalIcon,
	TicketIcon,
	TypeIcon,
	UserPlusIcon,
	UsersIcon,
} from "lucide-react";

import { DOCS_URL } from "@/components/core/docs-link";
import { EXTERNAL_LINKS } from "@/lib/legacy-redirects";

/**
 * The icon of every page of the account menu (account-menu.ts), in the menu
 * and in the sidebar once the player moved the page there.
 */
export const ACCOUNT_ICONS: Readonly<Record<string, LucideIcon>> = {
	"/about": InfoIcon,
	"/apply": UserPlusIcon,
	"/billing": CreditCardIcon,
	"/brand": PaletteIcon,
	"/commands": TerminalIcon,
	"/formatting": TypeIcon,
	"/help": CircleHelpIcon,
	"/history": HistoryIcon,
	"/privacy": ShieldCheckIcon,
	"/referrals": GiftIcon,
	"/rules": ScrollTextIcon,
	"/settings/connections": Link2Icon,
	"/settings/customization": PaintbrushIcon,
	"/settings/data": DatabaseIcon,
	"/settings/game": Gamepad2Icon,
	"/settings/general": SettingsIcon,
	"/settings/privacy": LockIcon,
	"/settings/sessions": MonitorSmartphoneIcon,
	"/sponsorship": HeartHandshakeIcon,
	"/support": LifeBuoyIcon,
	"/support/report": FlagIcon,
	"/terms": FileTextIcon,
	"/tickets": TicketIcon,
	[DOCS_URL]: BookOpenIcon,
	[RELEASES_URL]: SparklesIcon,
	[EXTERNAL_LINKS.discord]: MessageCircleIcon,
	[EXTERNAL_LINKS.steamGroup]: UsersIcon,
};
