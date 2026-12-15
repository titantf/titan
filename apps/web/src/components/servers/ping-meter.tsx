"use client";

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { gradeInfo, PING_TRIES } from "@/lib/ping/grade";

import type { RowPing } from "./browser-model";

const BAR_INDEXES = [0, 1, 2, 3] as const;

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

/** What a reading says in words, for the tooltip and screen readers. */
export function pingSentence(ping: RowPing): string {
	if (ping.state === "ok") {
		return `${ping.ms} ms from your connection`;
	}
	if (ping.state === "measuring") {
		return "Timing your connection";
	}
	if (ping.state === "failed") {
		return "Could not time your connection to this server";
	}
	return "Ping unknown: this server has no ping point yet, so your browser cannot time it";
}

/** The words in place of a number: no ping point, or a test that failed. */
function NoNumber({ ping }: { ping: RowPing }) {
	return (
		<span
			aria-hidden="true"
			className="whitespace-nowrap text-muted-foreground text-xs"
		>
			{ping.state === "failed" ? "Ping failed" : "Ping unknown"}
		</span>
	);
}

/**
 * A server's ping from this browser: bars and milliseconds. The tooltip says
 * how the number was made, because the old site's number was not the
 * player's own.
 */
export function PingMeter({
	ping,
	className,
}: {
	ping: RowPing;
	className?: string;
}) {
	if (ping.state === "none") {
		return (
			<Tooltip>
				<TooltipTrigger
					render={
						<span
							className={cn(
								"inline-flex items-center gap-2 text-muted-foreground text-sm",
								className
							)}
						/>
					}
				>
					<PingBars ping={ping} />
					<NoNumber ping={ping} />
					<span className="sr-only">{pingSentence(ping)}</span>
				</TooltipTrigger>
				<TooltipContent className="max-w-64 text-left leading-snug">
					This server has no ping point yet, so your browser cannot time your
					connection to it. No number is shown rather than a guess.
				</TooltipContent>
			</Tooltip>
		);
	}
	const info = ping.state === "ok" ? gradeInfo(ping.grade) : null;
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<span
						className={cn(
							"inline-flex items-center gap-2 text-sm tabular-nums",
							className
						)}
					/>
				}
			>
				<PingBars ping={ping} />
				{ping.state === "ok" ? (
					<span className="whitespace-nowrap">
						<span className="font-semibold">{ping.ms}</span>
						<span className="text-muted-foreground"> ms</span>
					</span>
				) : null}
				{ping.state === "measuring" ? (
					<span aria-hidden="true" className="text-muted-foreground">
						…
					</span>
				) : null}
				{ping.state === "failed" ? <NoNumber ping={ping} /> : null}
				<span className="sr-only">{pingSentence(ping)}</span>
			</TooltipTrigger>
			<TooltipContent className="max-w-64 space-y-1 text-left leading-snug">
				{ping.state === "ok" && info ? (
					<>
						<p className="font-medium">
							{info.label}: {ping.ms} ms from your connection
						</p>
						<p className="opacity-80">
							{info.note} Timed from your browser to this server's machine, best
							of {PING_TRIES} tries, <RelativeTime date={ping.at} />
							{ping.jitter > 0 ? `. Jitter ${ping.jitter} ms` : ""}.
						</p>
					</>
				) : (
					<p>
						{ping.state === "measuring"
							? "Timing your connection to this server's machine."
							: "Could not time your connection. A blocker or a strict network can stop the test."}
					</p>
				)}
			</TooltipContent>
		</Tooltip>
	);
}
