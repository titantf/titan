import type {
	CandidateBoard,
	CandidateDetail,
} from "@hype/contracts/staff-applications";
import { buttonVariants } from "@hype/ui/components/button";
import { ShieldAlertIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SupportRulesNote } from "@/components/apply/apply-intro";
import {
	candidateFacts,
	PositionChip,
	roleOf,
	SupportMeter,
} from "@/components/apply/candidate-card";
import { SupportActions } from "@/components/apply/support-actions";
import { ViewerDate } from "@/components/core/viewer-date";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerRole } from "@/components/player/player-level";
import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { SIDE_TITLE } from "@/components/site/section-title";
import { PersonAvatar } from "@/components/support/person-chip";
import { load } from "@/components/support/server-api";
import { SupportTabs } from "@/components/support/support-tabs";
import { describe, NOINDEX, privateMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

interface Props {
	params: Promise<{ id: string }>;
}

/** apiGet answers a repeat within one request: metadata and page share it. */
const loadCandidate = (id: string) =>
	load<CandidateDetail>(`/api/support/candidates/${id}`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { id } = await params;
	const res = await loadCandidate(id);
	if (!res.ok) {
		return { ...NOINDEX, title: "Candidate not found" };
	}
	const { person, pitch, position } = res.data.candidate;
	const role = roleOf(position)?.title ?? "staff";
	return privateMetadata({
		description: describe(
			`${person.name} applies for ${role} on Titan. ${pitch}`
		),
		path: `/apply/candidates/${id}`,
		title: `${person.name} for ${role} · Staff candidates`,
	});
}

const SUFFIX: Record<number, string> = { 1: "st", 2: "nd", 3: "rd" };

function ordinal(n: number): string {
	const teen = n % 100 >= 11 && n % 100 <= 13;
	return `${n}${teen ? "th" : (SUFFIX[n % 10] ?? "th")}`;
}

export default async function CandidatePage({ params }: Props) {
	const { id } = await params;
	const [res, me] = await Promise.all([loadCandidate(id), getMe()]);
	if (!res.ok) {
		notFound();
	}
	const {
		candidate: c,
		supporterList,
		concerns,
		ticketNumber,
		viewer,
	} = res.data;
	const board = await load<CandidateBoard>("/api/support/candidates", {
		position: c.position,
	});
	const field = board.ok ? board.data.items : [c];
	const top = Math.max(c.supporters, ...field.map((x) => x.supporters));
	const rank = 1 + field.filter((x) => x.supporters > c.supporters).length;
	const role = roleOf(c.position);

	return (
		<PageContainer className="max-w-5xl">
			<SupportTabs />
			<BackLink className="mb-3" href="/apply/candidates">
				All candidates
			</BackLink>
			<div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
				<section className="overflow-hidden rounded-3xl bg-card">
					<div className={`space-y-4 p-6 sm:p-8 ${role?.tone.soft ?? ""}`}>
						<div className="flex items-center gap-4">
							<PersonAvatar className="size-20 sm:size-24" person={c.person} />
							<div className="min-w-0 space-y-1.5">
								<PositionChip position={c.position} />
								<h1 className="text-balance font-display font-extrabold text-[clamp(1.9rem,7vw,3rem)] uppercase leading-[0.95]">
									<PlayerName context="profile" nameColor={c.person.nameColor}>
										{c.person.name}
									</PlayerName>
								</h1>
								<p className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground text-sm">
									<CareerLevelChip
										level={c.person.level}
										rebirths={c.person.rebirths}
									/>
									<PlayerRole steamId={c.person.steamId} />
									<span>· {candidateFacts(c).join(" · ")}</span>
								</p>
							</div>
						</div>
						<blockquote className="whitespace-pre-line text-lg leading-relaxed">
							{c.pitch}
						</blockquote>
					</div>
					<div className="space-y-4 p-6 sm:p-8">
						<SupportMeter candidate={c} large top={top} />
						{field.length > 1 ? (
							<p className="text-muted-foreground text-sm">
								{rank === 1 ? "Most backed" : `${ordinal(rank)} most backed`} of{" "}
								{field.length} {role?.title.toLowerCase()} candidates.
							</p>
						) : null}
						<SupportActions
							candidateId={c.id}
							name={c.person.name}
							own={me?.user.id === c.person.id}
							signedIn={Boolean(me)}
							supportOpen={c.supportOpen}
							viewer={viewer}
							vote={c.viewerVote}
						/>
						<SupportRulesNote />
					</div>
				</section>

				<div className="space-y-4">
					{ticketNumber !== null || concerns.length > 0 ? (
						<section className="space-y-3 rounded-3xl bg-destructive/10 p-5">
							<h2 className={`flex items-center gap-2 ${SIDE_TITLE}`}>
								<ShieldAlertIcon className="size-4 text-destructive" /> Staff
								only
							</h2>
							{ticketNumber === null ? null : (
								<Link
									className={buttonVariants({ size: "sm", variant: "outline" })}
									href={`/admin/support/tickets/${ticketNumber}` as Route}
								>
									Open the application (#{ticketNumber})
								</Link>
							)}
							{concerns.length > 0 ? (
								<ul className="space-y-3">
									{concerns.map((k) => (
										<li
											className="space-y-1 rounded-2xl bg-tint p-3"
											key={`${k.person.id}-${k.createdAt}`}
										>
											<p className="font-medium text-sm">
												{k.person.name}{" "}
												<span className="font-normal text-muted-foreground text-xs">
													<ViewerDate at={k.createdAt} format="day" />
												</span>
											</p>
											<p className="whitespace-pre-line text-sm">{k.reason}</p>
										</li>
									))}
								</ul>
							) : (
								<p className="text-muted-foreground text-sm">
									No concerns from players.
								</p>
							)}
						</section>
					) : null}

					<section className="space-y-3 rounded-3xl bg-card p-5">
						<h2 className={SIDE_TITLE}>Who backs {c.person.name}</h2>
						{supporterList.length > 0 ? (
							<ul className="space-y-3">
								{supporterList.map((s) => (
									<li className="flex gap-3" key={s.person.id}>
										<PersonAvatar person={s.person} />
										<div className="min-w-0">
											<p className="flex items-center gap-1.5 font-medium text-sm">
												<span className="truncate">{s.person.name}</span>
												<PlayerRole steamId={s.person.steamId} />
												<CareerLevelChip
													level={s.person.level}
													rebirths={s.person.rebirths}
												/>
											</p>
											{s.note ? (
												<p className="text-sm">{s.note}</p>
											) : (
												<p className="text-muted-foreground text-xs">
													Backed on <ViewerDate at={s.createdAt} format="day" />
												</p>
											)}
										</div>
									</li>
								))}
							</ul>
						) : (
							<p className="text-muted-foreground text-sm">
								Nobody yet. Be the first to back them.
							</p>
						)}
					</section>
				</div>
			</div>
		</PageContainer>
	);
}
