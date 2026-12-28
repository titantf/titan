"use client";

import { GUILD_NAME_MAX, GUILD_TAG_MAX } from "@hype/contracts/guilds-limits";
import { GUILD_BASE_SEATS } from "@hype/contracts/guilds-rules";
import { PlainInput } from "@hype/ui/components/plain-input";
import { type CSSProperties, useEffect, useId, useRef, useState } from "react";
import { COIN_METALS } from "@/components/achievements/catalog";
import { AchievementCoin } from "@/components/achievements/coin";
import { ServicePatch } from "@/components/achievements/service-patch";
import { BirthdayCake } from "@/components/birthday/cake";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { useFlags } from "@/hooks/use-flags";
import { PROMISES, STATUS_LABEL, statusNow } from "./titan2-data";
import "@/achievements.css";

/** Lines that come on screen together are stamped one after the other. */
const STAMP_GAP_MS = 90;

/**
 * The 2017 promise ledger under the header: one line per trailer promise.
 * Each line gets its stamp (Live now, Partly live, Coming later) the first
 * time the line itself is on screen, and jumps to its chapter when clicked.
 */
export function PromiseLedger() {
	const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
	const lines = useRef<HTMLOListElement>(null);
	const flags = useFlags();
	const promises = PROMISES.map((p) => ({ ...p, now: statusNow(p, flags) }));
	useEffect(() => {
		const io = new IntersectionObserver(
			(entries) => {
				const hit = entries
					.filter((e) => e.isIntersecting)
					.map((e) => (e.target as HTMLElement).dataset.promise)
					.filter((p): p is string => !!p);
				if (hit.length > 0) {
					setSeen((old) => new Set([...old, ...hit]));
				}
			},
			{ rootMargin: "0px 0px -15% 0px" }
		);
		for (const el of lines.current?.children ?? []) {
			io.observe(el);
		}
		return () => io.disconnect();
	}, []);
	return (
		<nav aria-label="The 2017 promises" className="t2-ledger">
			<p className="t2-ledger__head">
				<span>Promised in the 2017 trailer</span>
				<span>
					{promises.filter((p) => p.now === "live").length} of {promises.length}{" "}
					live now
				</span>
			</p>
			<ol ref={lines}>
				{promises.map((p, i) => (
					<li
						data-promise={p.id}
						data-seen={seen.has(p.id) ? "" : undefined}
						data-status={p.now}
						key={p.id}
					>
						<a href={`#${p.chapter}`}>
							<span className="t2-ledger__no">
								{String(i + 1).padStart(2, "0")}
							</span>
							<span className="t2-ledger__name">
								<b>{p.name}</b>
								<small>{p.line}</small>
							</span>
							<span
								className="t2-stamp"
								data-status={p.now}
								style={{ animationDelay: `${i * STAMP_GAP_MS}ms` }}
							>
								{STATUS_LABEL[p.now]}
							</span>
						</a>
					</li>
				))}
			</ol>
		</nav>
	);
}

/** Strike a coin up through the metals, Bronze to Australium. */
export function CoinStriker() {
	const [tier, setTier] = useState(-1);
	const [pop, setPop] = useState(0);
	const next = COIN_METALS[tier + 1];
	return (
		<div className="t2-try t2-coins">
			<div className="t2-coins__row">
				<span key={pop}>
					<AchievementCoin
						achievement={{ emblem: "crosshair", name: "Body Count" }}
						pop={pop > 0}
						size="xl"
						tier={tier}
					/>
				</span>
				<div className="space-y-1">
					<p className="t2-try__label">Body Count</p>
					<p className="t2-try__text">
						{tier < 0
							? "Not struck yet. 100 kills for Bronze."
							: `Struck in ${COIN_METALS[tier]?.name}.`}
					</p>
					<button
						className="t2-btn"
						onClick={() => {
							setTier((t) => (t >= 3 ? -1 : t + 1));
							setPop((n) => n + 1);
						}}
						type="button"
					>
						{next ? `Strike it in ${next.name}` : "Start over"}
					</button>
				</div>
			</div>
		</div>
	);
}

/** The patch rim for years of service. */
function rimOf(years: number): string {
	if (years >= 10) {
		return "gradient";
	}
	if (years >= 5) {
		return "gold";
	}
	return years >= 3 ? "silver" : "bronze";
}

/** How long have you been here? The patch that goes with it. */
export function PatchSlider() {
	const id = useId();
	const [years, setYears] = useState(3);
	return (
		<div className="t2-try t2-patch">
			<ServicePatch
				ghost={years === 0}
				service={{ kind: "years", years: Math.max(1, years) }}
				size="xl"
			/>
			<div className="min-w-0 flex-1 space-y-2">
				<label className="t2-try__label" htmlFor={id}>
					Years with Titan
				</label>
				<input
					className="t2-range"
					id={id}
					max={12}
					min={0}
					onChange={(e) => setYears(Number(e.target.value))}
					style={{ "--at": `${(years / 12) * 100}%` } as CSSProperties}
					type="range"
					value={years}
				/>
				<p className="t2-try__text">
					{years === 0
						? "New here. Your first patch arrives a year after you join."
						: `${years} ${years === 1 ? "year" : "years"} of service: a ${rimOf(years)} rim.`}
				</p>
			</div>
		</div>
	);
}

const TAG_RE = /[^A-Z0-9]/g;

/** Make a faction tag and see it in chat, the way the server prints it. */
export function TagMaker() {
	const [tag, setTag] = useState("TITN");
	const [name, setName] = useState("The Night Shift");
	const shown = tag || "TAG";
	const id = useId();
	return (
		<div className="t2-try t2-tags">
			<div className="t2-tags__form">
				<label htmlFor={`${id}-tag`}>
					<span className="t2-try__label">Tag</span>
					<PlainInput
						aria-label="Tag"
						id={`${id}-tag`}
						maxLength={GUILD_TAG_MAX}
						onChange={(e) =>
							setTag(e.target.value.toUpperCase().replace(TAG_RE, ""))
						}
						value={tag}
					/>
				</label>
				<label htmlFor={`${id}-faction`}>
					<span className="t2-try__label">Faction</span>
					<PlainInput
						aria-label="Faction"
						id={`${id}-faction`}
						maxLength={GUILD_NAME_MAX}
						onChange={(e) => setName(e.target.value)}
						value={name}
					/>
				</label>
			</div>
			<div
				aria-label={`Chat with the tag ${shown}`}
				className="t2-chat"
				role="img"
			>
				<p>
					<b className="t2-chat__tag">[{shown}]</b>{" "}
					<b className="t2-chat__red">Kazotsky Kid</b> : gg, {name || "faction"}{" "}
					on top
				</p>
				<p>
					<b className="t2-chat__tag">[{shown}]</b>{" "}
					<b className="t2-chat__blu">sentry_mom</b> : the sentry stays
				</p>
				<p className="t2-chat__sys">2 of {GUILD_BASE_SEATS} members online</p>
			</div>
		</div>
	);
}

/** Blow out the candle: the server announces you. */
export function CandleCake() {
	const [out, setOut] = useState(false);
	return (
		<div className="t2-try t2-cake" data-out={out ? "" : undefined}>
			<button
				aria-label={out ? "Light the candle again" : "Blow out the candle"}
				className="t2-cake__btn"
				onClick={() => setOut((o) => !o)}
				type="button"
			>
				{out ? <ConfettiBurst count={28} spread={120} /> : null}
				<BirthdayCake size={150} />
			</button>
			<div className="min-w-0 flex-1 space-y-3">
				<p className="t2-try__text">
					{out
						? "Make a wish. Then join a server."
						: "Click the cake to blow out the candle."}
				</p>
				<div aria-live="polite" className="t2-chat" role="status">
					{out ? (
						<p>
							<b className="t2-chat__pink">
								It&apos;s Kazotsky Kid&apos;s birthday today!
							</b>{" "}
							Wish them a happy one.
						</p>
					) : (
						<p className="t2-chat__sys">Kazotsky Kid is joining.</p>
					)}
				</div>
			</div>
		</div>
	);
}
