"use client";

import { Button } from "@hype/ui/components/button";
import { GiftIcon, PackageOpenIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { profileHref, UserAvatar } from "@/components/core/user-chip";
import type { BirthdayGiftSender, BirthdayPackage } from "./birthday";
import { birthdayGiftHref } from "./birthday";
import { BirthdayBox } from "./birthday-package";
import { BirthdayCake } from "./cake";

/** Bunting flags across the top, in the gradient's own stops. */
const FLAGS = 14;
/** Each flag's stop along the gradient, 0 .. FLAGS - 1. */
const FLAG_STOPS = Array.from({ length: FLAGS }, (_, stop) => stop);

function Bunting() {
	return (
		<span aria-hidden="true" className="bday-bunting">
			{FLAG_STOPS.map((stop) => (
				<i key={stop} style={{ "--i": stop } as CSSProperties} />
			))}
		</span>
	);
}

function Senders({
	from,
	count,
}: {
	from: BirthdayGiftSender[];
	count: number;
}) {
	const shown = from.slice(0, 5);
	const others = from.length - 1;
	return (
		<div className="flex items-center gap-3">
			<ul className="flex -space-x-2">
				{shown.map((s) => (
					<li key={s.steamId}>
						<Link
							className="block rounded-full ring-2 ring-[var(--bday-night)]"
							href={profileHref(s.steamId)}
							title={s.name}
						>
							<UserAvatar className="size-8" user={s} />
						</Link>
					</li>
				))}
			</ul>
			<p className="text-sm text-white/80">
				{count === 1 ? "1 gift" : `${count} gifts`} from{" "}
				{shown[0]?.name ?? "friends"}
				{others > 0
					? ` and ${others} ${others === 1 ? "other" : "others"}`
					: ""}
			</p>
		</div>
	);
}

/**
 * On someone's birthday, at the top of their profile: bunting, a big cake and
 * a confetti burst. Visitors get a Send a gift button; the owner sees their
 * birthday package and the gifts that came in today.
 * Styles: `.bday-banner` in birthday.css.
 */
export function BirthdayBanner({
	name,
	steamId,
	own,
	gifts,
	pack,
}: {
	name: string;
	steamId: string;
	own: boolean;
	gifts?: { count: number; from: BirthdayGiftSender[] } | null;
	pack?: BirthdayPackage | null;
}) {
	return (
		<section
			aria-label="Birthday"
			className="bday-banner relative isolate overflow-hidden rounded-3xl px-5 pt-10 pb-6 text-white sm:px-8 sm:pt-12 sm:pb-8"
		>
			<Bunting />
			<span aria-hidden="true" className="bday-banner-glow" />
			<div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-7">
				<span className="relative inline-flex shrink-0 self-start sm:self-center">
					<ConfettiBurst count={26} spread={110} />
					<BirthdayCake className="bday-banner-cake" size={104} />
				</span>
				<div className="min-w-0 flex-1 space-y-3">
					<p className="text-[13px] font-bold tracking-[0.18em] text-white/70 uppercase">
						{own ? "It's your birthday" : "Birthday today"}
					</p>
					<h2 className="font-display text-[clamp(1.9rem,7vw,3rem)] leading-[0.9] font-extrabold uppercase">
						{own ? (
							"Happy birthday!"
						) : (
							<>
								Happy birthday,{" "}
								<span className="bday-name break-words">{name}</span>
							</>
						)}
					</h2>
					{own ? (
						<div className="space-y-3">
							{pack ? <PackageLine pack={pack} /> : null}
							{gifts && gifts.count > 0 ? (
								<Senders count={gifts.count} from={gifts.from} />
							) : (
								<p className="text-sm text-white/75">
									Join any Titan server today and everyone will know.
								</p>
							)}
						</div>
					) : (
						<div className="flex flex-wrap items-center gap-3">
							<Button
								className="bday-gift-button text-[#121212] hover:text-[#121212]"
								render={<Link href={birthdayGiftHref(steamId) as Route} />}
							>
								<GiftIcon /> Send a gift
							</Button>
							<p className="text-sm text-white/75">
								A Titan+ pass or a gift card, wrapped for the day.
							</p>
						</div>
					)}
				</div>
			</div>
		</section>
	);
}

function PackageLine({ pack }: { pack: BirthdayPackage }) {
	const waiting = pack.status === "waiting";
	return (
		<div className="flex items-center gap-4 rounded-2xl bg-white/8 p-3 pr-4">
			<BirthdayBox opened={!waiting} size={56} />
			<div className="min-w-0 flex-1">
				<p className="font-bold">Your birthday package</p>
				<p className="text-sm text-white/75">
					{waiting
						? "A gift from Titan, waiting in your inventory."
						: "Opened. See you next year."}
				</p>
			</div>
			{waiting ? (
				<Button
					className="bday-gift-button shrink-0 text-[#121212] hover:text-[#121212]"
					render={<Link href={"/inventory" as Route} />}
					size="sm"
				>
					<PackageOpenIcon /> Open
				</Button>
			) : null}
		</div>
	);
}
