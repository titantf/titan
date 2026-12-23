import type { ReactNode } from "react";

import type { HomeResponse, UserHit } from "@/components/core/types";
import { PlayerRole } from "@/components/player/player-level";
import { AuthorAvatar } from "@/components/social/author";
import { PlayerLink } from "@/components/social/profile-hover";

import { BandGiftLinks } from "./gifts/band-gift-links";

/** Pennants along the top edge (more than any width needs; the band clips them). */
const PENNANTS = Array.from({ length: 40 }, (_, i) => i);

/** Avatars shown before the "+N" chip. */
const FACES = 6;

/**
 * The cake on the right of the band: a plate, two tiers with dripping icing
 * and three candles whose flames flicker (birthday.css; still for reduced
 * motion). Our own drawing in the band's ink and white.
 */
function CakeArt({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={`birthday-cake-art ${className ?? ""}`}
			viewBox="0 0 72 72"
		>
			{/* flames */}
			<g fill="#fff">
				<path
					className="birthday-flame"
					d="M24 5c2.6 2.8 3.8 5 3.8 6.6a3.8 3.8 0 0 1-7.6 0C20.2 10 21.4 7.8 24 5Z"
				/>
				<path
					className="birthday-flame"
					d="M36 2c2.6 2.8 3.8 5 3.8 6.6a3.8 3.8 0 0 1-7.6 0C32.2 7 33.4 4.8 36 2Z"
				/>
				<path
					className="birthday-flame"
					d="M48 5c2.6 2.8 3.8 5 3.8 6.6a3.8 3.8 0 0 1-7.6 0C44.2 10 45.4 7.8 48 5Z"
				/>
			</g>
			<g fill="currentColor" opacity=".9">
				<circle cx="24" cy="12" r="1.3" />
				<circle cx="36" cy="9" r="1.3" />
				<circle cx="48" cy="12" r="1.3" />
			</g>
			{/* candles */}
			<g fill="#fff" opacity=".92">
				<rect height="11" rx="1.2" width="3.4" x="22.3" y="16" />
				<rect height="14" rx="1.2" width="3.4" x="34.3" y="13" />
				<rect height="11" rx="1.2" width="3.4" x="46.3" y="16" />
			</g>
			<g fill="currentColor" opacity=".35">
				<path d="M22.3 19.5 25.7 18v1.6l-3.4 1.5ZM22.3 23.5l3.4-1.5v1.6l-3.4 1.5ZM34.3 17l3.4-1.5v1.6L34.3 18.6ZM34.3 21l3.4-1.5v1.6l-3.4 1.5ZM34.3 25l3.4-1.5v1.6l-3.4 1.5ZM46.3 19.5l3.4-1.5v1.6l-3.4 1.5ZM46.3 23.5l3.4-1.5v1.6l-3.4 1.5Z" />
			</g>
			{/* top tier */}
			<rect fill="currentColor" height="13" rx="3" width="36" x="18" y="27" />
			<path
				d="M18 30a3 3 0 0 1 3-3h30a3 3 0 0 1 3 3v2.6c-1.4 1.6-3 1.6-4.4 0-1.5-1.7-3-1.7-4.5 0-1.5 1.7-3 1.7-4.5 0s-3-1.7-4.5 0-3 1.7-4.5 0-3-1.7-4.5 0-3 1.6-4.1.5Z"
				fill="#fff"
				opacity=".9"
			/>
			{/* bottom tier */}
			<rect fill="currentColor" height="19" rx="3.5" width="52" x="10" y="40" />
			<path
				d="M10 43.5a3.5 3.5 0 0 1 3.5-3.5h45a3.5 3.5 0 0 1 3.5 3.5v3c-1.6 1.9-3.4 1.9-5 0-1.7-2-3.4-2-5.1 0-1.7 2-3.4 2-5.1 0s-3.4-2-5.1 0-3.4 2-5.1 0-3.4-2-5.1 0-3.4 2-5.1 0-3.4-2-5.1 0c-1.4 1.6-2.9 1.9-4.8.6Z"
				fill="#fff"
				opacity=".9"
			/>
			<g fill="#fff" opacity=".55">
				<circle cx="20" cy="53" r="1.4" />
				<circle cx="30" cy="54.5" r="1.4" />
				<circle cx="42" cy="53" r="1.4" />
				<circle cx="52" cy="54.5" r="1.4" />
			</g>
			{/* plate */}
			<rect
				fill="currentColor"
				height="4"
				opacity=".55"
				rx="2"
				width="64"
				x="4"
				y="61"
			/>
		</svg>
	);
}

function NameLink({ user }: { user: UserHit }) {
	return (
		<>
			<PlayerLink
				className="font-bold underline-offset-2 hover:underline"
				steamId={user.steamId}
			>
				{user.name || user.steamId}
			</PlayerLink>
			<PlayerRole className="ms-1 align-[-0.125em]" steamId={user.steamId} />
		</>
	);
}

/** "A", "A and B", "A, B and 3 others" with linked names. */
function NameList({ users, total }: { users: UserHit[]; total: number }) {
	const named = users.slice(0, total > 3 ? 2 : 3);
	const others = total - named.length;
	const parts: ReactNode[] = [];
	named.forEach((u, i) => {
		if (i > 0) {
			parts.push(i === named.length - 1 && others === 0 ? " and " : ", ");
		}
		parts.push(<NameLink key={u.steamId} user={u} />);
	});
	if (others > 0) {
		parts.push(` and ${others} ${others === 1 ? "other" : "others"}`);
	}
	return <>{parts}</>;
}

/**
 * Home page band (signed-in home, every screen size) on days when someone
 * has a birthday: the 2026 colours drifting behind bunting, who is
 * celebrating, their faces and a cake. When the viewer is one of them it
 * wishes them first. Friends among them get a "Send a gift" link
 * (gifts/band-gift-links.tsx). Nothing renders on days without birthdays.
 */
export function BirthdayBand({
	birthdays,
	viewer,
}: {
	birthdays: HomeResponse["birthdays"] | undefined;
	/** The signed-in player; `birthday` comes from the server (also for a private profile). */
	viewer: { birthday: boolean; name: string; steamId: string | null } | null;
}) {
	const users = birthdays?.users ?? [];
	const mine = viewer?.birthday ? viewer : null;
	if (!birthdays || (users.length === 0 && !mine)) {
		return null;
	}
	// The server lists a celebrating viewer first; a private one is not listed or counted.
	const listed = Boolean(mine && users.some((u) => u.steamId === mine.steamId));
	const others = users.filter((u) => !(listed && u.steamId === mine?.steamId));
	const othersTotal = birthdays.count - (listed ? 1 : 0);
	const extra = birthdays.count - Math.min(users.length, FACES);

	let line: ReactNode;
	if (mine && othersTotal > 0) {
		line = (
			<>
				Your name wears the birthday badge all day. Also celebrating:{" "}
				<NameList total={othersTotal} users={others} />.
			</>
		);
	} else if (mine) {
		line = "Your name wears the birthday badge all day, here and in game.";
	} else {
		line = (
			<>
				<NameList total={birthdays.count} users={users} />{" "}
				{birthdays.count === 1 ? "is" : "are"} celebrating today. Say happy
				birthday!
			</>
		);
	}

	return (
		<section
			aria-label="Birthdays today"
			className="birthday-fill mx-4 mb-2 rounded-2xl"
		>
			<div aria-hidden="true" className="flex h-3.5 overflow-hidden">
				{PENNANTS.map((i) => (
					<svg
						aria-hidden="true"
						className="h-3.5 w-5 shrink-0"
						key={i}
						style={{ opacity: [0.7, 0.22, 0.4][i % 3] }}
						viewBox="0 0 20 14"
					>
						<path
							d="M2 0h16l-8 12Z"
							fill={i % 3 === 1 ? "currentColor" : "#fff"}
						/>
					</svg>
				))}
			</div>
			<div className="flex items-center gap-3 px-4 pt-1.5 pb-3.5 sm:gap-5 sm:px-5">
				<div className="min-w-0 flex-1">
					<h2 className="font-display font-extrabold text-[22px] uppercase leading-none sm:text-[26px]">
						{mine ? `Happy birthday, ${mine.name}!` : "Birthdays today"}
					</h2>
					<p className="mt-1.5 text-[13px] leading-snug sm:text-sm">{line}</p>
					<div className="mt-2.5 flex items-center gap-1.5 empty:hidden">
						{users.slice(0, FACES).map((u) => (
							<PlayerLink
								aria-label={u.name}
								key={u.steamId}
								steamId={u.steamId}
								title={u.name}
							>
								<AuthorAvatar author={{ ...u, plus: false }} />
							</PlayerLink>
						))}
						{extra > 0 ? (
							<span className="inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-[color-mix(in_oklch,var(--birthday-ink)_14%,transparent)] px-2 font-bold text-xs">
								+{extra}
							</span>
						) : null}
					</div>
					{/* Friends celebrating today who can still get a gift from the viewer. */}
					{viewer ? <BandGiftLinks /> : null}
				</div>
				<CakeArt className="size-16 shrink-0 sm:size-20" />
			</div>
		</section>
	);
}
