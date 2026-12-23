import type { HomeTitleHolder } from "@hype/contracts/titles";
import { titleDef, titleTooltip } from "@hype/contracts/titles-catalog";
import { ChevronRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { PlayerLevel } from "@/components/player/player-level";
import { AuthorAvatar } from "@/components/social/author";
import { PlayerLink } from "@/components/social/profile-hover";
import { TitleChip } from "./title-chip";

/**
 * Home page band: who holds a title right now, one face per title, highest
 * priority first (region owners, then the titles of the day). It is one row
 * at every width and scrolls sideways when the holders do not fit, so it adds
 * the same small height to the top of the page on a phone and on a desktop.
 * Private profiles are not listed (the server leaves them out). Nothing
 * renders while no title is held.
 */
export function TitlesBand({
	titles,
}: {
	titles: HomeTitleHolder[] | undefined;
}) {
	const holders = (titles ?? []).filter((holder) => titleDef(holder.id));
	if (holders.length === 0) {
		return null;
	}
	return (
		<section
			aria-label="Titles of the day"
			className="mx-4 mb-2 flex items-stretch gap-1.5 rounded-2xl bg-card p-1.5"
		>
			<Link
				className="group flex shrink-0 flex-col justify-center rounded-xl bg-tint px-3 py-1.5 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
				href={"/titles" as Route}
			>
				<h2 className="font-display font-extrabold text-[15px] uppercase leading-[1.05]">
					Titles
					<br />
					of the day
				</h2>
				<span className="mt-0.5 inline-flex items-center gap-0.5 text-[11px] text-muted-foreground">
					See the races
					<ChevronRightIcon
						aria-hidden="true"
						className="size-3 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
					/>
				</span>
			</Link>
			<ul className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
				{holders.map((holder) => (
					<li className="shrink-0" key={holder.id}>
						<PlayerLink
							className="flex h-full items-center gap-2 rounded-xl px-2 py-1.5 outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
							steamId={holder.player.steamId}
							title={`${holder.player.name}: ${titleTooltip({ id: holder.id })}, ${holder.text}`}
						>
							<AuthorAvatar
								author={{ ...holder.player, plus: false }}
								size="sm"
							/>
							<span className="flex min-w-0 flex-col items-start gap-1">
								<TitleChip label title={{ id: holder.id }} />
								<span className="flex items-center gap-1.5">
									<span className="max-w-36 truncate font-medium text-[13px] leading-none">
										{holder.player.name}
									</span>
									<PlayerLevel marks="icon" steamId={holder.player.steamId} />
								</span>
							</span>
						</PlayerLink>
					</li>
				))}
			</ul>
		</section>
	);
}
