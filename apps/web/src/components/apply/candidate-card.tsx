import type {
	CandidateBoard,
	CandidateSummary,
} from "@hype/contracts/staff-applications";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { PersonAvatar } from "@/components/support/person-chip";

import { ROLES } from "./staff-roles";
import { SupportActions } from "./support-actions";

const COLOR = /^[0-9a-f]{3,8}$/iu;
const DAY = 86_400_000;

export const roleOf = (position: CandidateSummary["position"]) =>
	ROLES.find((r) => r.position === position) ?? ROLES[0];

export function closesLabel(c: CandidateSummary): string {
	if (!c.supportOpen) {
		return "Support closed";
	}
	const days = Math.ceil((Date.parse(c.supportClosesAt) - Date.now()) / DAY);
	return days <= 1 ? "Closes today" : `${days} days left`;
}

const YEAR = new Intl.DateTimeFormat("en-GB", {
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});

export function candidateFacts(c: CandidateSummary): string[] {
	return [
		`Level ${c.person.level}`,
		`${c.hours.toLocaleString("en-US")} h played`,
		...(c.memberSince
			? [`Joined ${YEAR.format(new Date(c.memberSince))}`]
			: []),
	];
}

/** Bar of this candidate's supporters against the most backed one on the board. */
export function SupportMeter({
	candidate,
	top,
	large = false,
}: {
	candidate: CandidateSummary;
	top: number;
	large?: boolean;
}) {
	const role = roleOf(candidate.position);
	const share = top > 0 ? Math.max(4, (candidate.supporters / top) * 100) : 0;
	return (
		<div className="space-y-1.5">
			<div className="flex items-baseline justify-between gap-2">
				<span className="flex items-baseline gap-1.5">
					<span
						className={cn(
							"font-display leading-none font-extrabold tabular-nums",
							large ? "text-5xl" : "text-3xl"
						)}
					>
						{candidate.supporters}
					</span>
					<span className="text-muted-foreground text-sm">
						{candidate.supporters === 1 ? "player backs" : "players back"}{" "}
						{large ? candidate.person.name : "them"}
					</span>
				</span>
				<span className="text-muted-foreground shrink-0 text-xs">
					{closesLabel(candidate)}
				</span>
			</div>
			<div className="bg-tint-strong h-2 overflow-hidden rounded-full">
				<div
					className={cn("h-full rounded-full", role?.tone.fill)}
					style={{ width: `${share}%` }}
				/>
			</div>
		</div>
	);
}

export function PositionChip({
	position,
}: {
	position: CandidateSummary["position"];
}) {
	const role = roleOf(position);
	return (
		<span
			className={cn(
				"font-display inline-flex rounded-full px-2 py-0.5 text-[11px] font-extrabold tracking-wide uppercase",
				role?.tone.fill
			)}
		>
			{role?.title}
		</span>
	);
}

export function CandidateCard({
	candidate: c,
	top,
	meId,
	viewer,
}: {
	candidate: CandidateSummary;
	top: number;
	meId: string | null;
	viewer: CandidateBoard["viewer"];
}) {
	const role = roleOf(c.position);
	const href = `/apply/candidates/${c.id}` as Route;
	const color = COLOR.test(c.person.nameColor)
		? `#${c.person.nameColor}`
		: undefined;
	return (
		<article className="bg-card flex flex-col gap-4 overflow-hidden rounded-2xl">
			<Link
				className={cn(
					"hover:bg-tint flex items-center gap-3 p-4 pb-3 transition-colors",
					role?.tone.soft
				)}
				href={href}
			>
				<PersonAvatar className="size-14" person={c.person} />
				<div className="min-w-0 space-y-1">
					<PositionChip position={c.position} />
					<p
						className="font-display truncate text-xl leading-none font-extrabold uppercase"
						style={{ color }}
					>
						{c.person.name}
					</p>
					<p className="text-muted-foreground truncate text-xs">
						{candidateFacts(c).join(" · ")}
					</p>
				</div>
			</Link>
			<blockquote className="line-clamp-4 px-4 text-[15px] leading-relaxed">
				{c.pitch}
			</blockquote>
			<div className="mt-auto space-y-3 px-4 pb-4">
				<SupportMeter candidate={c} top={top} />
				<div className="flex flex-wrap items-center justify-between gap-2">
					<SupportActions
						candidateId={c.id}
						compact
						name={c.person.name}
						own={meId === c.person.id}
						signedIn={meId !== null}
						supportOpen={c.supportOpen}
						viewer={viewer}
						vote={c.viewerVote}
					/>
					<Link
						className="text-muted-foreground hover:text-foreground text-sm"
						href={href}
					>
						Read more
					</Link>
				</div>
			</div>
		</article>
	);
}
