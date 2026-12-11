import type { HomeTitleHolder } from "@hype/contracts/titles";
import { titleDef, titleTooltip } from "@hype/contracts/titles-catalog";
import { ChevronRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { AuthorAvatar, profileHref } from "@/components/social/author";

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
			className="bg-card mx-4 mb-2 flex items-stretch gap-1.5 rounded-2xl p-1.5"
		>
			<Link
				className="group bg-tint hover:bg-tint-strong focus-visible:ring-ring flex shrink-0 flex-col justify-center rounded-xl px-3 py-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
				href={"/titles" as Route}
			>
				<h2 className="font-display text-[15px] leading-[1.05] font-extrabold uppercase">
					Titles
					<br />
					of the day
				</h2>
				<span className="text-muted-foreground mt-0.5 inline-flex items-center gap-0.5 text-[11px]">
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
						<Link
							className="hover:bg-tint focus-visible:ring-ring flex h-full items-center gap-2 rounded-xl px-2 py-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
							href={profileHref(holder.player.steamId)}
							prefetch={false}
							title={`${holder.player.name}: ${titleTooltip({ id: holder.id })}, ${holder.text}`}
						>
							<AuthorAvatar
								author={{ ...holder.player, plus: false }}
								size="sm"
							/>
							<span className="flex min-w-0 flex-col items-start gap-1">
								<TitleChip label title={{ id: holder.id }} />
								<span className="max-w-36 truncate text-[13px] leading-none font-medium">
									{holder.player.name}
								</span>
							</span>
						</Link>
					</li>
				))}
			</ul>
		</section>
	);
}
