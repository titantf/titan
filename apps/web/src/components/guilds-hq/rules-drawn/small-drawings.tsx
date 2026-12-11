import { ArrowRightIcon } from "lucide-react";

import { GuildBanner } from "../banner/guild-banner";
import type { BannerPattern, GuildFlag } from "../types";
import { Figure } from "./figures";

// The small drawings of the rule tiles. All decoration: the line under each
// one carries the rule in words.

/** A grey figure, a 24-hour dial, then the same figure lit. */
export function WaitDrawing() {
	return (
		<div aria-hidden="true" className="flex items-center gap-2">
			<Figure className="text-foreground/25" />
			<ArrowRightIcon className="text-muted-foreground size-3.5" />
			<svg
				aria-hidden="true"
				className="size-12"
				focusable="false"
				viewBox="0 0 48 48"
			>
				<circle
					className="text-foreground/25"
					cx="24"
					cy="24"
					fill="none"
					r="20"
					stroke="currentColor"
					strokeWidth="4"
				/>
				<path
					d="M24 4A20 20 0 1 1 4 24"
					fill="none"
					stroke="var(--guild)"
					strokeLinecap="round"
					strokeWidth="4"
				/>
				<text
					className="font-display font-extrabold"
					fill="currentColor"
					fontSize="13"
					textAnchor="middle"
					x="24"
					y="28.5"
				>
					24 H
				</text>
			</svg>
			<ArrowRightIcon className="text-muted-foreground size-3.5" />
			<Figure className="text-(--guild)" />
		</div>
	);
}

/** The banner keeps its points; the member walks off without them. */
export function LeaveDrawing({ flag }: { flag: GuildFlag }) {
	return (
		<div aria-hidden="true" className="flex items-center gap-2">
			<GuildBanner className="w-7" flag={flag} size="sm" />
			<span className="font-display rounded bg-(--guild)/20 px-1.5 py-0.5 text-sm leading-none font-extrabold tabular-nums">
				+1,200
			</span>
			<span className="border-muted-foreground ml-2 w-6 border-t border-dashed" />
			<ArrowRightIcon className="text-muted-foreground -ml-2.5 size-3.5" />
			<Figure className="text-foreground/25" />
		</div>
	);
}

/** Two banners with level bars between them: an even match. */
export function RivalDrawing({
	flag,
	rival,
}: {
	flag: GuildFlag;
	rival: GuildFlag | null;
}) {
	const theirs = rival?.color ?? "var(--muted-foreground)";
	return (
		<div aria-hidden="true" className="flex items-center gap-2.5">
			<GuildBanner className="w-7" flag={flag} size="sm" />
			<div className="w-20 space-y-1.5">
				{[52, 47].map((ours) => (
					<div className="flex h-2 gap-0.5" key={ours}>
						<span
							className="rounded-l-[3px] bg-(--guild)"
							style={{ width: `${ours}%` }}
						/>
						<span
							className="flex-1 rounded-r-[3px]"
							style={{ backgroundColor: theirs }}
						/>
					</div>
				))}
			</div>
			{rival ? (
				<GuildBanner className="w-7" flag={rival} size="sm" />
			) : (
				<span className="h-10 w-7 rounded-sm border border-dashed" />
			)}
		</div>
	);
}

const LOOKS: BannerPattern[] = ["plain", "quarter", "saltire"];

/** The same banner in three earned looks, the last with the gold trim. */
export function LooksDrawing({ flag }: { flag: GuildFlag }) {
	return (
		<div aria-hidden="true" className="flex items-end gap-2">
			{LOOKS.map((pattern, index) => (
				<GuildBanner
					className="w-7"
					flag={{
						...flag,
						id: `${flag.id}-${pattern}`,
						pattern,
						trim: index === LOOKS.length - 1 ? "gold" : "none",
					}}
					key={pattern}
					size="sm"
				/>
			))}
		</div>
	);
}
