// The perks of the /plus "Try it" stage (plus-try.tsx) and the list they are
// picked from.
"use client";

/** The perks with a preview, by their title in plus-perks.ts. */
export const TRY_GROUPS = [
	{
		perks: ["Exclusive tag", "Custom tag", "Fake item messages"],
		title: "Chat",
	},
	{ perks: ["Exclusive HUD status", "Target HUD"], title: "HUD" },
	{
		perks: ["Trails+", "Lost trails", "Respawn effects", "Player skins"],
		title: "On your merc",
	},
	{
		perks: [
			"100 emote slots",
			"Name color",
			"Custom banner",
			"Custom URL",
			"Titan+ badge",
		],
		title: "Website",
	},
] as const;

export type TryPerk = (typeof TRY_GROUPS)[number]["perks"][number];

export const TRY_PERKS: ReadonlySet<string> = new Set(
	TRY_GROUPS.flatMap((group) => group.perks)
);

export function PerkList({
	onPick,
	perk,
}: {
	onPick: (perk: TryPerk) => void;
	perk: TryPerk;
}) {
	return (
		<nav
			aria-label="Perks to try"
			className="-mx-1 -mt-1 flex gap-1.5 overflow-x-auto p-1 lg:mx-0 lg:mt-0 lg:flex-col lg:gap-4 lg:overflow-visible lg:px-0 lg:pt-0"
		>
			{TRY_GROUPS.map((group) => (
				<div className="contents lg:block lg:space-y-1" key={group.title}>
					<p className="hidden font-medium text-muted-foreground text-xs uppercase tracking-wide lg:block">
						{group.title}
					</p>
					{group.perks.map((title) => (
						<button
							aria-pressed={title === perk}
							className="inline-flex h-9 shrink-0 items-center rounded-lg bg-muted px-3 font-medium text-muted-foreground text-sm hover:text-foreground aria-pressed:bg-foreground aria-pressed:text-background lg:flex lg:w-full"
							key={title}
							onClick={() => onPick(title)}
							type="button"
						>
							{title}
						</button>
					))}
				</div>
			))}
		</nav>
	);
}
