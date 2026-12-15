import { Button } from "@hype/ui/components/button";
import { PackageOpenIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import type { BirthdayPackage } from "./birthday";
import { BirthdayBox } from "./birthday-package";
import { BirthdayCake } from "./cake";
import { BannerGiftActionLazy } from "./gifts/banner-gift-action-lazy";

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

/**
 * On someone's birthday, at the top of their profile: bunting, a big cake and
 * a confetti burst. Visitors who are friends get a Send a gift button; the
 * owner sees their birthday package and, in `presents`, the presents their
 * friends sent (gifts/received-presents.tsx).
 * Styles: `.bday-banner` in birthday.css. It clips with `overflow: clip`,
 * not hidden: a hidden box can still be scrolled, and focusing or scrolling
 * to a present's Unwrap button inside it slid the cake and bunting out of
 * view on phones.
 * A server component: its client parts are the confetti and the visitor's
 * gift action, which loads on demand (gifts/banner-gift-action-lazy.tsx).
 */
export function BirthdayBanner({
	name,
	steamId,
	own,
	pack,
	presents,
}: {
	name: string;
	steamId: string;
	own: boolean;
	pack?: BirthdayPackage | null;
	/** Owner only: the presents from friends, to unwrap. */
	presents?: ReactNode;
}) {
	return (
		<section
			aria-label="Birthday"
			className="bday-banner relative isolate overflow-clip rounded-3xl px-5 pt-10 pb-6 text-white sm:px-8 sm:pt-12 sm:pb-8"
		>
			<Bunting />
			<span aria-hidden="true" className="bday-banner-glow" />
			<div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-7">
				<span className="relative inline-flex shrink-0 self-start sm:self-center">
					<ConfettiBurst count={26} spread={110} />
					<BirthdayCake className="bday-banner-cake" size={104} />
				</span>
				<div className="min-w-0 flex-1 space-y-3">
					<p className="font-bold text-[13px] text-white/70 uppercase tracking-[0.18em]">
						{own ? "It's your birthday" : "Birthday today"}
					</p>
					<h2 className="font-display font-extrabold text-[clamp(1.9rem,7vw,3rem)] uppercase leading-[0.9]">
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
							<p className="text-sm text-white/75">
								Join any Titan server today and everyone will know.
							</p>
						</div>
					) : (
						<BannerGiftActionLazy steamId={steamId} />
					)}
				</div>
			</div>
			{own && presents ? (
				<div className="relative z-10 mt-5 empty:hidden">{presents}</div>
			) : null}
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
					nativeButton={false}
					render={<Link href={"/inventory" as Route} />}
					size="sm"
				>
					<PackageOpenIcon /> Open
				</Button>
			) : null}
		</div>
	);
}
