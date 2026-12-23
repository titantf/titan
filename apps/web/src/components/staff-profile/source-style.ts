import type { AdminXpSource } from "@hype/contracts/admin-xp";
import {
	STAFF_XP_SERIES,
	STAFF_XP_SERIES_LABELS,
	type StaffXpSeries,
} from "@hype/contracts/staff-profile";
import type { ChartConfig } from "@hype/ui/components/chart";
import {
	BanIcon,
	CalendarDaysIcon,
	ClockIcon,
	DoorOpenIcon,
	ImageIcon,
	type LucideIcon,
	MessageCircleIcon,
	MessageSquareOffIcon,
	MicOffIcon,
	ScaleIcon,
	ServerCrashIcon,
	ShieldIcon,
	TicketIcon,
	Trash2Icon,
	TriangleAlertIcon,
} from "lucide-react";

/**
 * The theme's five chart colours and what they mean on staff pages (#1333):
 * blue tickets, red bans, yellow playtime and mutes, green appeals, grey
 * kicks and the rest.
 */
export type ChartColor = 1 | 2 | 3 | 4 | 5;

export const chartVar = (n: ChartColor) => `var(--chart-${n})`;

/** The 15% fill behind an icon in its colour. */
export const chartTint = (n: ChartColor) =>
	`color-mix(in oklab, var(--chart-${n}) 15%, transparent)`;

interface SourceStyle {
	color: ChartColor;
	icon: LucideIcon;
	/** The short name on an action row. */
	label: string;
}

export const SOURCE_STYLE: Record<AdminXpSource, SourceStyle> = {
	appeal: { color: 4, icon: ScaleIcon, label: "Appeal" },
	ban: { color: 2, icon: BanIcon, label: "Ban" },
	discord_activity: { color: 5, icon: MessageCircleIcon, label: "Discord" },
	discord_mod: { color: 5, icon: ShieldIcon, label: "Discord moderation" },
	event: { color: 5, icon: CalendarDaysIcon, label: "Event" },
	gag: { color: 3, icon: MessageSquareOffIcon, label: "Gag" },
	gallery: { color: 5, icon: ImageIcon, label: "Gallery" },
	kick: { color: 5, icon: DoorOpenIcon, label: "Kick" },
	mute: { color: 3, icon: MicOffIcon, label: "Mute" },
	removal: { color: 5, icon: Trash2Icon, label: "Removal" },
	report: { color: 1, icon: TicketIcon, label: "Ticket" },
	server_issue: { color: 5, icon: ServerCrashIcon, label: "Server issue" },
	server_time: { color: 3, icon: ClockIcon, label: "Time on servers" },
	warn: { color: 5, icon: TriangleAlertIcon, label: "Warning" },
};

/** Events keep their grey; the rest is ink, so the two greys never meet in a bar (#1500). */
const SERIES_COLOR: Record<StaffXpSeries, string> = {
	appeals: chartVar(4),
	bans: chartVar(2),
	events: chartVar(5),
	other: "var(--foreground)",
	tickets: chartVar(1),
	time: chartVar(3),
};

/** "Team XP by week": one stack per series in its colour. */
export const WEEKLY_CONFIG: ChartConfig = Object.fromEntries(
	STAFF_XP_SERIES.map((s) => [
		s,
		{ color: SERIES_COLOR[s], label: STAFF_XP_SERIES_LABELS[s] },
	])
);
