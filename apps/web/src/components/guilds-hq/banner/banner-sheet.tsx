import { PageContainer, PageHeader } from "@/components/site/page-header";

import { GuildName } from "../parts";
import type { BannerPattern, GuildFlag } from "../types";
import {
	BANNER_PATTERNS,
	BANNER_PATTERNS_EARNED,
	GUILD_COLORS,
	GUILD_EMBLEMS,
} from "../types";
import { EMBLEM_LABELS } from "./emblems";
import { GuildBanner } from "./guild-banner";

const PATTERNS: BannerPattern[] = [
	...BANNER_PATTERNS,
	...BANNER_PATTERNS_EARNED,
];

const flag = (color: number, emblem: number, pattern: number): GuildFlag => ({
	color: GUILD_COLORS[color % GUILD_COLORS.length] ?? "#64748b",
	emblem: GUILD_EMBLEMS[emblem % GUILD_EMBLEMS.length] ?? "shield",
	id: `sheet-${color}-${emblem}`,
	name: `Sample ${EMBLEM_LABELS[GUILD_EMBLEMS[emblem % GUILD_EMBLEMS.length] ?? "shield"]}`,
	pattern: PATTERNS[pattern % PATTERNS.length] ?? "plain",
	tag: "SMPL",
	trim: pattern % PATTERNS.length === PATTERNS.length - 1 ? "gold" : "none",
});

/**
 * Design check, dev only: every emblem on every colour at the medium size,
 * the seven patterns at the large size, and the pennant next to a name.
 */
export function BannerSheet() {
	return (
		<PageContainer className="space-y-8">
			<PageHeader
				className="pb-0"
				description="Ten emblems on ten colours, seven patterns, three sizes."
				title="Banner sheet"
			/>
			<div className="flex flex-wrap items-start gap-4">
				{PATTERNS.map((pattern, index) => (
					<figure className="text-center" key={pattern}>
						<GuildBanner
							className="w-28 sm:w-32"
							flag={flag(index + 3, index, index)}
							label
							size="lg"
						/>
						<figcaption className="text-muted-foreground mt-2 text-xs">
							{pattern}
						</figcaption>
					</figure>
				))}
			</div>
			<div className="grid grid-cols-5 gap-x-2 gap-y-4 sm:grid-cols-10">
				{GUILD_COLORS.flatMap((hex, color) =>
					GUILD_EMBLEMS.map((name, emblem) => (
						<GuildBanner
							className="mx-auto w-14"
							flag={flag(color, emblem, color + emblem)}
							key={`${hex}-${name}`}
							label
							size="md"
						/>
					))
				)}
			</div>
			<ul className="bg-card grid gap-x-6 gap-y-2 rounded-2xl border p-4 sm:grid-cols-2 lg:grid-cols-5">
				{GUILD_COLORS.flatMap((hex, color) =>
					[0, 5].map((shift) => (
						<li className="text-sm" key={`${hex}-${shift}`}>
							<GuildName flag={flag(color, color + shift, color)} />
						</li>
					))
				)}
			</ul>
		</PageContainer>
	);
}
