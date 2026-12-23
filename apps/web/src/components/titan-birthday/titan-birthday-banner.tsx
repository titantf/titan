"use client";

import {
	TITAN_FOUNDED,
	titanBirthdayNow,
	titanHatId,
	titanHatName,
} from "@hype/contracts/flair-titan-birthday";
import { HatArt } from "@/components/flair/hat-art";
import { WearButton } from "@/components/flair/wear-button";
import { MarkShapes } from "@/components/site/logo";
import { MARK_VIEW_BOX } from "@/lib/brand-mark";

/** "10 November 2015", the same on the server and in the browser. */
const FOUNDED = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	timeZone: "UTC",
	year: "numeric",
}).format(new Date(TITAN_FOUNDED));

/**
 * Titan's birthday week (10 to 16 November, @hype/contracts/
 * flair-titan-birthday): an ink panel with a Titan blue glow, Titan's sword
 * large behind the copy and the year's hat beside it. `owned` swaps the
 * founding line for the player's own hat and a Wear it button. Renders
 * nothing outside the week or in a year without a hat. Where it shows and
 * who gets the hat are the caller's (Engineer 2).
 * Styles: `.titan-bday` in titan-birthday.css.
 */
export function TitanBirthdayBanner({
	now = Date.now(),
	owned = false,
}: {
	now?: number;
	owned?: boolean;
}) {
	const day = titanBirthdayNow(now);
	const hat = day ? titanHatName(day.year) : null;
	if (!(day && hat)) {
		return null;
	}
	return (
		<section
			aria-label="Titan's birthday"
			className="titan-bday relative isolate overflow-hidden rounded-3xl px-5 py-7 sm:px-8 sm:py-9"
		>
			<span aria-hidden="true" className="titan-bday-glow" />
			<svg
				aria-hidden="true"
				className="titan-bday-mark"
				focusable="false"
				viewBox={MARK_VIEW_BOX}
			>
				<MarkShapes />
			</svg>
			<div className="relative z-10 flex flex-col-reverse gap-6 sm:flex-row sm:items-center sm:gap-8">
				<div className="min-w-0 flex-1 space-y-3">
					<p className="titan-bday-eyebrow font-bold text-[13px] uppercase tracking-[0.18em]">
						Birthday week
					</p>
					<h2 className="font-display font-extrabold text-[clamp(2rem,7vw,3.25rem)] leading-[0.95]">
						Titan turns <span className="titan-bday-age">{day.age}</span>
					</h2>
					<p className="text-sm text-white/75 sm:text-base">
						Founded {FOUNDED}.{" "}
						{owned
							? `Your ${hat} (${day.year}) is in your loadout.`
							: `This year's hat is the ${hat}.`}
					</p>
					{owned ? (
						<WearButton
							className="titan-bday-button"
							id={titanHatId(day.year)}
						/>
					) : null}
				</div>
				<span className="titan-bday-hat self-start sm:self-center">
					<HatArt id={titanHatId(day.year)} />
				</span>
			</div>
		</section>
	);
}
