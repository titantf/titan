"use client";

// /thanks (#1354): the thank-you page for the 2026 Gathering (20 Dec 2026,
// event #1057) and for the year. A winter night in the Christmas Season's
// palette (thanks.css) with titan blue for the links: the title, the group
// photo (group-photo.tsx), every guest's name, a thank-you for the year and
// what comes next on Titan 3. Site fonts only.

import { plainPlayerName } from "@hype/contracts/colour-codes";
import type { PlayerCard } from "@hype/contracts/social";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useRef, useState } from "react";

import { scrollBehavior } from "@/lib/a11y";
import { EXTERNAL_LINKS } from "@/lib/external-links";

import { GroupPhoto } from "./group-photo";
import { GuestCard } from "./guest-card";
import { GATHERING, type GatheringGuest, GUESTS, guestKey } from "./guests";
import { PHOTO_CLASSES } from "./photo-spots";
import "@/thanks.css";

const DISPLAY = "font-display font-black uppercase";
const KICKER = "font-bold font-display text-sm uppercase tracking-[0.12em]";

const inGame = GUESTS.filter((guest) => guest.steamId).length;
const finished = GUESTS.filter((guest) => guest.finished).length;
const host = GUESTS.find((guest) => guest.host);

function Pill({
	children,
	href,
	tone = "blue",
}: {
	children: ReactNode;
	href: string;
	tone?: "blue" | "snow";
}) {
	const outside = href.startsWith("http");
	const className = cn("thx-pill", tone === "snow" && "thx-pill--snow");
	const inner = (
		<>
			{children}
			<ArrowRightIcon aria-hidden="true" className="size-4" />
		</>
	);
	return outside ? (
		<a
			className={className}
			href={href}
			rel="noopener noreferrer"
			target="_blank"
		>
			{inner}
		</a>
	) : (
		<Link className={className} href={href as Route}>
			{inner}
		</Link>
	);
}

export function ThanksPage({
	players,
}: {
	/** Live player cards by SteamID64; a Discord-only guest has none. */
	players: Record<string, PlayerCard>;
}) {
	const [focus, setFocus] = useState<string | null>(null);
	/** The 3D view is on, instead of the picture. */
	const [live, setLive] = useState(false);
	const stageRef = useRef<HTMLDivElement>(null);
	const cheerRef = useRef<((key: string) => void) | null>(null);
	const playerOf = (guest: GatheringGuest): PlayerCard | undefined =>
		guest.steamId ? players[guest.steamId] : undefined;
	/** Their name today, else the one they came with. */
	const nameOf = (guest: GatheringGuest): string =>
		plainPlayerName(playerOf(guest)?.name) || guest.name;
	/** Lights a guest from the list up on the photo, and brings it on screen. */
	const pick = (key: string) => {
		setFocus(key);
		cheerRef.current?.(key);
		stageRef.current?.scrollIntoView({
			behavior: scrollBehavior(),
			block: "nearest",
		});
	};

	return (
		<div className="thx">
			<header className="thx-hero">
				<p className={cn(KICKER, "thx-kicker")}>
					The 2026 Gathering · 20 December
				</p>
				<h1 className={cn(DISPLAY, "thx-title")}>
					Thank you <span className="thx-title-year">for 2026</span>
				</h1>
				<p className="thx-lead">
					We got together one last time this year: on the titan.tf HK x1000
					server, in the Discord's Plaza Lounge and over a small Christmas
					campaign contract. Here is everyone who came, in one photo.
				</p>
				<ul className="thx-facts">
					<li>
						<strong>{GUESTS.length}</strong> in the photo
					</li>
					<li>
						<strong>{inGame}</strong> played on our servers
					</li>
					<li>
						<strong>{finished}</strong> finished it
					</li>
					{host ? (
						<li>
							Hosted by <strong>{nameOf(host)}</strong>
						</li>
					) : null}
				</ul>
			</header>

			<GroupPhoto
				cheerRef={cheerRef}
				focus={focus}
				live={live}
				nameOf={nameOf}
				onFocus={setFocus}
				onLive={setLive}
				stageRef={stageRef}
			/>
			<p className="thx-hint">
				{live
					? "Point at anyone to see their name, tap to make them cheer, drag to look around."
					: "Point at or tap anyone to see their name."}{" "}
				Players wear what they wore on our servers that night.
			</p>

			<section aria-labelledby="thx-guests" className="thx-section">
				<h2 className={cn(DISPLAY, "thx-h2")} id="thx-guests">
					Everyone who came
				</h2>
				<p className="thx-hint">
					{live
						? "Tap a card to make them cheer."
						: "Tap a card to find them in the photo."}{" "}
					Tap a picture to open their profile.
				</p>
				<ul className="thx-names">
					{GUESTS.map((guest) => {
						const key = guestKey(guest);
						return (
							<GuestCard
								cheers={live}
								cls={PHOTO_CLASSES.get(key)}
								guest={guest}
								key={key}
								name={nameOf(guest)}
								on={focus === key}
								onPick={() => pick(key)}
								onPoint={() => setFocus(key)}
								player={playerOf(guest)}
							/>
						);
					})}
				</ul>
				<p className="thx-small">
					From the gathering's campaign contract on our servers and the Discord
					event's guest list. Missing from the photo?{" "}
					<a
						className="thx-link"
						href={EXTERNAL_LINKS.discord}
						rel="noopener noreferrer"
						target="_blank"
					>
						Tell us in the Discord
					</a>{" "}
					and we will add you.
				</p>
			</section>

			<section aria-labelledby="thx-year" className="thx-section thx-year">
				<h2 className={cn(DISPLAY, "thx-h2")} id="thx-year">
					To everyone who played this year
				</h2>
				<p>
					Every match, trade, bug report and idea you sent made Titan better.
					Thank you for playing, for building it with us and for bringing your
					friends along.
				</p>
				<h2 className={cn(DISPLAY, "thx-h2 thx-next")}>
					Next: Titan 3's first full year
				</h2>
				<p>
					Titan 3 came this December with the Return of the Legends update.
					Season 1 runs until 28 February, and 2027 is the first whole year on
					the new Titan. See you on the servers.
				</p>
				<div className="thx-actions">
					<Pill href="/return-of-the-legends">What's new in Titan 3</Pill>
					<Pill href={GATHERING.eventPath} tone="snow">
						The gathering's event page
					</Pill>
					<Pill href={EXTERNAL_LINKS.discord} tone="snow">
						Join the Discord
					</Pill>
				</div>
			</section>
		</div>
	);
}
