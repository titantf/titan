"use client";

import { cn } from "@hype/ui/lib/utils";
import { InfoIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import {
	gradeInfo,
	PING_MISSES_BEFORE_DOWN,
	PING_TRIES,
} from "@/lib/ping/grade";

import type { RowPing } from "./browser-model";
import { TapHint } from "./tap-hint";

const BAR_INDEXES = [0, 1, 2, 3] as const;

/** Tries per server in Titan Launcher's ping (apps/desktop src-tauri ping.rs). */
const LAUNCHER_TRIES = 3;

/** Four signal bars. Decorative: the number next to them carries the value. */
export function PingBars({
	ping,
	size = "sm",
	className,
}: {
	ping: RowPing;
	size?: "sm" | "lg";
	className?: string;
}) {
	const bars = ping.state === "ok" ? gradeInfo(ping.grade).bars : 0;
	return (
		<span
			aria-hidden="true"
			className={cn("ping-bars", className)}
			data-bars={bars}
			data-measuring={ping.state === "measuring" ? "" : undefined}
			data-ping-grade={ping.state === "ok" ? ping.grade : undefined}
			data-size={size}
		>
			{BAR_INDEXES.map((i) => (
				<i key={i} style={{ "--i": i } as CSSProperties} />
			))}
		</span>
	);
}

/** Timed to the server's cloud region, not its own machine (#942). */
const regionOf = (ping: RowPing): string | undefined =>
	ping.state === "none" ? undefined : ping.regionPlace;

/** What a reading says in words, for the tooltip and screen readers. */
export function pingSentence(ping: RowPing): string {
	const region = regionOf(ping);
	if (ping.state === "ok" && ping.launcher) {
		return `${ping.ms} ms from your PC, measured by Titan Launcher`;
	}
	if (ping.state === "ok") {
		return region
			? `About ${ping.ms} ms from your connection to the server's region, ${region}`
			: `${ping.ms} ms from your connection`;
	}
	if (ping.state === "measuring") {
		return "Timing your connection";
	}
	if (ping.state === "failed") {
		return region
			? `No answer from the ping point in ${region}, so no ping for this server yet`
			: "No answer from this server's ping point, so no ping yet";
	}
	if (ping.state === "blocked") {
		return "Your browser or an extension blocked the ping test for this server";
	}
	return "No ping point: your browser has nothing to time for this server";
}

const NO_NUMBER_WORDS = {
	blocked: "Blocked by your browser or an extension",
	failed: "No answer",
	none: "No ping point",
} as const;

/** The words in place of a number: no ping point, or a test that failed. */
function NoNumber({ ping }: { ping: RowPing }) {
	const words =
		ping.state === "blocked" || ping.state === "failed"
			? NO_NUMBER_WORDS[ping.state]
			: NO_NUMBER_WORDS.none;
	return (
		<span
			aria-hidden="true"
			className={cn(
				"text-muted-foreground text-xs",
				ping.state === "blocked" ? "leading-tight" : "whitespace-nowrap"
			)}
		>
			{words}
		</span>
	);
}

/** The tooltip of a reading that has no number yet, or will not get one. */
function NoReadingNote({
	ping,
	region,
}: {
	ping: Exclude<RowPing, { state: "ok" | "none" }>;
	region: string | undefined;
}) {
	if (ping.state === "measuring") {
		return (
			<p>
				Timing your connection to{" "}
				{region ? `the server's region (${region})` : "this server's machine"}.
			</p>
		);
	}
	if (ping.state === "blocked") {
		return (
			<p>
				Your browser, an ad or tracker blocker, or your network refused the
				small test file the page times, so there is no number. The game itself
				is not affected. Allow titan.tf in the blocker to see your ping here.
			</p>
		);
	}
	return (
		<p>
			{region ? `The ping point in ${region}` : "This server's ping point"} did
			not answer {PING_MISSES_BEFORE_DOWN} times in a row. It may be down, or
			your network may drop it. The game server is not affected, and the page
			tries again every 30 seconds.
		</p>
	);
}

/** How an "ok" reading was made, for its tooltip. */
function OkNote({ ping }: { ping: Extract<RowPing, { state: "ok" }> }) {
	const info = gradeInfo(ping.grade);
	const region = ping.regionPlace;
	if (ping.launcher) {
		return (
			<>
				<p className="font-medium">
					{info.label}: {ping.ms} ms from your PC
				</p>
				<p className="opacity-80">
					{info.note} Measured by Titan Launcher, which asks the server directly
					the way TF2 does (A2S). Best of {LAUNCHER_TRIES} tries,{" "}
					<RelativeTime date={ping.at} />.
				</p>
			</>
		);
	}
	return (
		<>
			<p className="font-medium">
				{info.label}: {region ? "about " : ""}
				{ping.ms} ms from your connection
			</p>
			<p className="opacity-80">
				{info.note}{" "}
				{region
					? `Timed from your browser to the server's region (${region}), because a browser cannot send the game's own ping. In game it is usually within a few ms of this.`
					: "Timed from your browser to this server's machine."}{" "}
				Middle of {PING_TRIES} tries, <RelativeTime date={ping.at} />
				{ping.jitter > 0 ? `. Jitter ${ping.jitter} ms` : ""}.
			</p>
			{ping.missed ? (
				<p className="opacity-80">
					The latest tries got no answer, so this is the last good reading. The
					page keeps trying.
				</p>
			) : null}
		</>
	);
}

/**
 * One line above a list in which no server got a number (`pingOutage`), so
 * the reason shows once instead of on every row (#942).
 */
export function PingOutageNote({ kind }: { kind: "blocked" | "failed" }) {
	return (
		<p className="flex items-start gap-2 px-4 pt-3 text-muted-foreground text-xs leading-snug">
			<InfoIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
			{kind === "blocked"
				? "Your browser or an extension blocks the small test file this page times, so no ping shows. Allow titan.tf in the blocker to see it. Joining is not affected."
				: "Our ping points are not answering your browser right now, so no ping shows. The page keeps trying every 30 seconds. Joining is not affected."}
		</p>
	);
}

/**
 * A server's ping from this browser: bars and milliseconds. The hint says
 * how the number was made, because the old site's number was not the
 * player's own.
 */
export function PingMeter({
	ping,
	className,
	quiet = false,
}: {
	ping: RowPing;
	className?: string;
	/** The list explains a missing number once (`PingOutageNote`): bars only. */
	quiet?: boolean;
}) {
	if (ping.state === "none") {
		return (
			<TapHint
				className={cn(
					"shrink items-center gap-2 text-muted-foreground text-sm",
					className
				)}
				tip="Neither this server nor its region has a ping point, so your browser has nothing to time. No number is shown rather than a guess."
				tipClassName="max-w-64 text-left leading-snug"
			>
				<PingBars ping={ping} />
				<NoNumber ping={ping} />
				<span className="sr-only">{pingSentence(ping)}</span>
			</TapHint>
		);
	}
	const region = regionOf(ping);
	return (
		<TapHint
			className={cn(
				"shrink items-center gap-2 text-sm tabular-nums",
				className
			)}
			tip={
				ping.state === "ok" ? (
					<OkNote ping={ping} />
				) : (
					<NoReadingNote ping={ping} region={region} />
				)
			}
			tipClassName="max-w-64 text-left leading-snug [&>p+p]:mt-1"
		>
			<PingBars ping={ping} />
			{ping.state === "ok" ? (
				<span className="whitespace-nowrap">
					{region ? (
						<span aria-hidden="true" className="text-muted-foreground">
							~
						</span>
					) : null}
					<span className="font-semibold">{ping.ms}</span>
					<span className="text-muted-foreground"> ms</span>
				</span>
			) : null}
			{ping.state === "measuring" ? (
				<span aria-hidden="true" className="text-muted-foreground">
					…
				</span>
			) : null}
			{!quiet && (ping.state === "failed" || ping.state === "blocked") ? (
				<NoNumber ping={ping} />
			) : null}
			<span className="sr-only">{pingSentence(ping)}</span>
		</TapHint>
	);
}
