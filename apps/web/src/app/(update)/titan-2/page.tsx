/* biome-ignore-all lint/performance/noImgElement: painted art at fixed sizes, no image service needed */
import { wardrobeArt } from "@hype/contracts/wardrobe-art";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { BirthdayBox } from "@/components/birthday/birthday-package";
import { OpenSection } from "@/components/core/open-section";
import {
	HolidayRibbonCorner,
	HollySprig,
} from "@/components/holiday/holiday-decor";
import { HolidayPreviewOverride } from "@/components/holiday/holiday-preview-override";
import { LevelBadge } from "@/components/seasons/level-badge";
import { SeasonCrest } from "@/components/seasons/season-crest";
import {
	CandleCake,
	CoinStriker,
	PatchSlider,
	PromiseLedger,
	TagMaker,
} from "@/components/update/interactive";
import { LaunchCountdown } from "@/components/update/launch-countdown";
import { Sticker } from "@/components/update/status-sticker";
import { CHANGES, NUMBERS, SEASONS } from "@/components/update/titan2-data";
import "@/components/update/titan2.css";
import { Art, Part, TitleCard } from "@/components/update/titan2-parts";
import { pageMetadata } from "@/lib/seo";

// The TITAN 2.0 major update page, in the shape of Valve's TF2 update
// minisites: a painted header, a memo, numbered parts with art and things to
// try, the trailer's title cards between them, and every change at the end.

export const metadata: Metadata = pageMetadata({
	description:
		"TITAN 2.0: the update the 2017 trailer promised. A new titan.tf, player profiles, seasons, guilds, birthdays, strikes and Store 2.0.",
	path: "/titan-2",
	title: "TITAN 2.0",
});

/**
 * Open ahead of launch (Friday 1 January 2027, 00:00 UTC, #505) with a
 * countdown in the header, which turns to "Out now" by itself. The stickers
 * say what players can use today (titan2-data.ts), before and after launch.
 */
export default function Titan2Page() {
	return (
		<main className="t2">
			{/* `?holiday=1` / `?holiday=0` preview of the Christmas dressing (no effect otherwise) */}
			<HolidayPreviewOverride />
			{/* ---------- Header ---------- */}
			<header className="t2-hero">
				<img
					alt="A crowd of mercs in party hats and scarves, mugs raised, by a fireplace"
					className="t2-hero__art"
					fetchPriority="high"
					height={720}
					src="/landing/celebrations.webp"
					width={1280}
				/>
				{/* Christmas only (holiday.css): snow over the hero and the season's ribbon */}
				<div aria-hidden="true" className="xmas-only t2-xmas-snow" />
				<HolidayRibbonCorner />
				<div className="t2-hero__title">
					<img
						alt="titan.tf"
						className="t2-hero__logo"
						height={48}
						src="/brand/logo.svg"
						width={48}
					/>
					<p className="t2-hero__kicker">The titan.tf major update</p>
					<h1>
						<span className="t2-hero__name">
							Titan <b>2.0</b>
						</span>
						<span className="t2-hero__sub">Better late</span>
					</h1>
					<p className="xmas-only t2-xmas-quip">
						<HollySprig />
						With the new year
						<HollySprig />
					</p>
					<LaunchCountdown />
					<div className="t2-hero__actions">
						<Link className="t2-btn t2-btn--go" href="/">
							Open titan.tf
						</Link>
						<a className="t2-btn" href="#memo">
							What&apos;s new
						</a>
					</div>
				</div>
			</header>

			<div className="t2-ledger-wrap">
				<PromiseLedger />
			</div>

			{/* ---------- The memo ---------- */}
			<section aria-label="What this is" className="t2-memo" id="memo">
				<div className="t2-memo__paper">
					<p className="t2-memo__to">
						<b>To:</b> Every merc who ever joined a Titan server
						<br />
						<b>Re:</b> That trailer
					</p>
					<p className="t2-memo__lead">
						In 2017 a trailer promised you factions, birthdays, strikes and
						sheriffs, an auction house, a new store and real player profiles.
					</p>
					<p>
						This is that update. titan.tf is rebuilt from the ground up, the
						promises are being kept one by one, and a few things nobody promised
						came along too: seasons, achievements, and a patch for every year
						you have been here.
					</p>
					<p className="t2-memo__sign">The titan.tf team</p>
					<span aria-hidden="true" className="t2-memo__stamp">
						Approved
					</span>
				</div>
			</section>

			<ul aria-label="TITAN 2.0 by the numbers" className="t2-numbers">
				{NUMBERS.map(([value, label, note]) => (
					<li key={label}>
						<b>{value}</b>
						<span>{label}</span>
						<small>{note}</small>
					</li>
				))}
			</ul>

			{/* ---------- 1. A new home ---------- */}
			<Part
				id="home"
				kicker="The old site served us well. This one is built to last."
				number={1}
			>
				<div className="t2-split">
					<div className="t2-copy">
						<p>
							One place for everything: a feed, the forum, profiles,
							leaderboards, the market and the casino. Pick your team colour and
							the whole site wears it, in light or dark.
						</p>
						<ul className="t2-ticks">
							<li>Coinflips, jackpots, safes and lotteries</li>
							<li>A gift shop for Titan+ passes and gift cards</li>
							<li>The Quiet look, for fewer moving parts</li>
							<li>Class silhouettes for players without a picture</li>
						</ul>
					</div>
					<Art
						alt="A BLU Medic asleep over a chess board while a RED Scout points at him"
						src="/landing/headquarters.webp"
						tilt="r"
					/>
				</div>
			</Part>

			<TitleCard n={1}>Player profiles</TitleCard>

			{/* ---------- 2. Profiles ---------- */}
			<Part
				id="profiles"
				kicker="Your items and statistics were promised. Then we kept going."
				number={2}
			>
				<div className="t2-copy t2-copy--wide">
					<p>
						Every profile shows a player's items, statistics and activity. New
						in this update: 16 <b>achievements</b>, each a coin struck again in
						a better metal as you go further, and a{" "}
						<b>years-of-service patch</b>. Players from before dates were kept
						wear the 1st Gen shield. Try both:
					</p>
				</div>
				<div className="t2-tries">
					<CoinStriker />
					<PatchSlider />
				</div>
			</Part>

			{/* ---------- 3. Seasons ---------- */}
			<Part
				id="seasons"
				kicker="Not in the trailer. Season 1 runs until 28 February."
				number={3}
			>
				<div className="t2-copy t2-copy--wide">
					<p>
						Season 1 began in December. From March, every month is a season with
						its own colour. Everything you already earn XP for counts toward
						season levels, with badges at 5, 15, 30 and 50. The top three of
						each season stand on the podium.
					</p>
				</div>
				<ul
					aria-label="The first seasons"
					className="t2-crests"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll box must take focus to scroll with the keyboard.
					tabIndex={0}
				>
					{SEASONS.map((s) => (
						<li key={s.number}>
							<SeasonCrest season={s} size="md" />
						</li>
					))}
				</ul>
				<ul aria-label="Season level metals" className="t2-levels">
					{[
						[1, "Tin"],
						[5, "Bronze"],
						[15, "Silver"],
						[30, "Gold"],
						[50, "Australium"],
					].map(([level, metal]) => (
						<li key={metal}>
							<LevelBadge level={Number(level)} size="lg" />
							<span>{metal}</span>
						</li>
					))}
				</ul>
			</Part>

			<TitleCard n={2}>Factions</TitleCard>

			{/* ---------- 4. Factions ---------- */}
			<Part
				id="factions"
				kicker="Twenty-five mercs, one tag, one name on the board."
				number={4}
			>
				<div className="t2-split">
					<div className="t2-copy">
						<p>
							Create a faction or join one, up to 25 members. Give your officers
							ranks, climb the board, and wear your tag next to your name. On
							titan.tf they are called guilds.
						</p>
						<OpenSection href="/guilds">
							<p>
								<Link className="t2-btn" href="/guilds">
									Find a guild
								</Link>
							</p>
						</OpenSection>
						<p className="t2-note">Faction wars and resources come after.</p>
					</div>
					<TagMaker />
				</div>
			</Part>

			<TitleCard n={3}>Birthday system</TitleCard>

			{/* ---------- 5. Birthdays ---------- */}
			<Part
				id="birthdays"
				kicker="Tell us the day. We never ask for the year."
				number={5}
			>
				<div className="t2-split t2-split--art-left">
					<CandleCake />
					<div className="t2-copy">
						<ul className="t2-steps">
							<li>
								<b>Presents</b>
								<span>
									Your friends hear about it, and can wrap you something from
									their inventory.
								</span>
							</li>
							<li>
								<b>A badge for the day</b>
								<span>
									Next to your name on the site and in the game's chat.
								</span>
							</li>
							<li>
								<b>A package from Titan</b>
								<span>
									A Shop voucher once a year. Save your birthday at least 30
									days before.
								</span>
							</li>
						</ul>
						<BirthdayBox className="t2-bday-box" size={72} />
					</div>
				</div>
			</Part>

			<TitleCard n={4}>Strike system and sheriffs</TitleCard>

			{/* ---------- 6. Law ---------- */}
			<Part
				id="law"
				kicker="Fair rules, written down, with volunteers to back them."
				number={6}
			>
				<div className="t2-split">
					<div className="t2-copy">
						<div aria-label="Three strikes" className="t2-strikes" role="img">
							<span data-on="">1</span>
							<span data-on="">2</span>
							<span>3</span>
						</div>
						<p>
							An offence can bring a <b>strike</b>. The third active strike is a
							permanent ban. Staff can take a strike back, and a ban can be
							appealed.
						</p>
					</div>
					<div className="t2-copy">
						<ul aria-label="Sheriff ranks" className="t2-sheriffs">
							{["Sheriff I", "Sheriff II", "Sheriff III", "Sheriff IV"].map(
								(rank, i) => (
									<li key={rank} style={{ "--i": i } as CSSProperties}>
										<span aria-hidden="true" className="t2-star">
											{i + 1}
										</span>
										{rank}
									</li>
								)
							)}
						</ul>
						<p>
							<b>Sheriffs</b> come later: players who step in when an admin
							isn't around, and rise through four ranks by reporting well.
						</p>
					</div>
				</div>
			</Part>

			<TitleCard n={5}>Store 2.0</TitleCard>

			{/* ---------- 7. Store ---------- */}
			<Part
				id="store"
				kicker="Paid in credits, which you earn by playing."
				number={7}
			>
				<div className="t2-copy t2-copy--wide">
					<p>
						Looks for your profile, in the Shop: poses that stand still or move,
						and Unusual effects, each at a plain price in credits. Hats, frames,
						nameplates, effects, banners and name styles sit next to them. Wear
						them from your Loadout.
					</p>
					<p>
						<Link className="t2-btn" href="/shop?category=Site+Look">
							Open the Shop
						</Link>
					</p>
				</div>
				<ul aria-label="From the Shop" className="t2-wardrobe">
					{[
						["pose-1", "A still pose"],
						["taunt-kazotsky", "Kazotsky Kick"],
						["unusual-burning-flames", "Burning Flames"],
						["pose-5", "Another still pose"],
						["unusual-circling-heart", "Circling Heart"],
					].map(([file, label]) => (
						<li key={file}>
							<img
								alt=""
								height={240}
								loading="lazy"
								src={wardrobeArt(`${file}.webp`)}
								width={240}
							/>
							<span>{label}</span>
						</li>
					))}
				</ul>
			</Part>

			<TitleCard n={6}>Auction house</TitleCard>

			{/* ---------- 8. Auction ---------- */}
			<Part id="auction" kicker="The last promise on the list." number={8}>
				<div className="t2-ticket">
					<div className="t2-ticket__body">
						<p className="t2-ticket__lot">Lot No. 0001</p>
						<p className="t2-ticket__item">Your rarest hat</p>
						<dl>
							<div>
								<dt>Starting bid</dt>
								<dd>5 credits</dd>
							</div>
							<div>
								<dt>Highest bid</dt>
								<dd>?</dd>
							</div>
						</dl>
					</div>
					<p className="t2-ticket__stub">Highest bid wins</p>
				</div>
			</Part>

			{/* ---------- Join ---------- */}
			<section aria-labelledby="join-title" className="t2-join">
				<h2 id="join-title">Report for duty</h2>
				<ol className="t2-join__steps">
					<li>
						<b>1</b>Sign in with Steam on titan.tf
					</li>
					<li>
						<b>2</b>Join any Titan server
					</li>
					<li>
						<b>3</b>Climb this season&apos;s board
					</li>
				</ol>
				<div className="t2-hero__actions">
					<Link className="t2-btn t2-btn--go t2-btn--big" href="/">
						Open titan.tf
					</Link>
					<OpenSection href="/servers">
						<Link className="t2-btn t2-btn--big" href="/servers">
							Find a server
						</Link>
					</OpenSection>
				</div>
			</section>

			{/* ---------- Every change ---------- */}
			<details className="motion-details t2-notes">
				<summary>The full list of changes</summary>
				<div className="t2-notes__body">
					{CHANGES.map((g) => (
						<div key={g.group}>
							<h3>{g.group}</h3>
							<ul>
								{g.items.map(([line, status, flag]) => (
									<li key={line}>
										{line} <Sticker flag={flag} status={status} />
									</li>
								))}
							</ul>
						</div>
					))}
				</div>
			</details>

			<footer className="t2-foot">
				<p>
					titan.tf is a community project and is not affiliated with Valve
					Corporation. Team Fortress, the Team Fortress logo and all related art
					are trademarks of Valve Corporation.
				</p>
			</footer>
		</main>
	);
}
