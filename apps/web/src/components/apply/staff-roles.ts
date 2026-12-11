// The positions on /apply (moderator, admin and Hero) and what each staff
// role can do, for the comparison table. Source of truth for the tools:
// docs/staff-roles.md (the staff tool matrix). Keep both in step. Hero is a
// community title, not a staff role, so it has no tools in the table.
import type { StaffPosition } from "@hype/contracts/staff-applications";

export interface RoleInfo {
	/** Who may apply. */
	apply: string;
	/** One line: what the job is about day to day. */
	focus: string;
	/** Plural for lists and filters ("Moderators", "Heroes"). */
	plural: string;
	position: StaffPosition;
	title: string;
	/** Tailwind text/fill classes for the role's colour. */
	tone: { fill: string; soft: string; text: string };
	/** Pick this role if... */
	youIf: string[];
}

export const ROLES: readonly RoleInfo[] = [
	{
		apply: "Any player who meets the requirements",
		focus:
			"Keep the servers, chat and forums friendly. You're the first person players meet when something goes wrong.",
		plural: "Moderators",
		position: "moderator",
		title: "Moderator",
		tone: {
			fill: "bg-brand text-brand-foreground",
			soft: "bg-brand/15",
			text: "text-brand-text",
		},
		youIf: [
			"You play most days and like helping new players",
			"You stay calm when chat heats up",
			"You want to handle reports, bans and appeals",
		],
	},
	{
		apply: "Current Titan moderators only",
		focus:
			"Look after the network itself: game servers, site alerts, the shop's orders and contract rewards.",
		plural: "Admins",
		position: "admin",
		title: "Admin",
		tone: {
			fill: "bg-warning text-background",
			soft: "bg-warning/15",
			text: "text-warning",
		},
		youIf: [
			"You've moderated here and know the tools well",
			"You can fix a broken server without being told how",
			"You're careful with anything that touches players' items or money",
		],
	},
	{
		// Legacy apply.php Hero panel, minus the early feature previews: there
		// is no preview programme to give Heroes.
		apply: "Any player who isn't staff",
		focus:
			"Care about the future of the community and report players, bugs and exploits as soon as you find them, without abusing them. Heroes play a part in decision making and work closely with the moderation team.",
		plural: "Heroes",
		position: "hero",
		title: "Hero",
		tone: {
			fill: "bg-accent-purple text-white",
			soft: "bg-accent-purple/15",
			text: "text-accent-purple",
		},
		youIf: [
			"You report bugs and exploits instead of using them",
			"You care about where titan.tf goes next",
			"You want a say without taking on moderation",
		],
	},
];

/** The two staff roles, in the order of the comparison table. */
export const STAFF_ROLES = ROLES.filter((r) => r.position !== "hero");

export interface Ability {
	admin: boolean;
	label: string;
	moderator: boolean;
	note?: string;
}

export interface AbilityGroup {
	items: readonly Ability[];
	title: string;
}

export const ABILITIES: readonly AbilityGroup[] = [
	{
		items: [
			{
				admin: true,
				label: "Ban and unban players, on the site and in game",
				moderator: true,
			},
			{
				admin: true,
				label: "Handle reports, tickets and ban appeals",
				moderator: true,
			},
			{
				admin: true,
				label: "Moderate the forums and review help articles",
				moderator: true,
			},
			{ admin: true, label: "Use the in-game admin menu", moderator: true },
			{ admin: true, label: "Post announcements to Discord", moderator: true },
			{
				admin: true,
				label: "Make event code packs in the Challenge Factory",
				moderator: true,
				note: "Small packs only",
			},
		],
		title: "Moderation",
	},
	{
		items: [
			{
				admin: true,
				label: "Run console commands on game servers (RCON)",
				moderator: false,
			},
			{
				admin: true,
				label: "Put up site-wide alerts",
				moderator: false,
			},
			{
				admin: true,
				label: "Sign a player out on every device",
				moderator: false,
			},
		],
		title: "Servers and site",
	},
	{
		items: [
			{
				admin: true,
				label: "Deliver, fail or refund shop orders",
				moderator: false,
			},
			{
				admin: true,
				label: "Grant Titanium to players",
				moderator: false,
				note: "Never to yourself",
			},
			{
				admin: true,
				label: "Restock contracts and edit their rewards",
				moderator: false,
			},
			{
				admin: true,
				label: "Set trust levels for the Game API",
				moderator: false,
			},
		],
		title: "Shop and economy",
	},
];
