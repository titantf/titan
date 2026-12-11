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
import { PlayerName } from "@/components/flair/player-name";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { SIDE_TITLE } from "@/components/site/section-title";
import { PersonAvatar } from "@/components/support/person-chip";
import { load } from "@/components/support/server-api";
import { SupportTabs } from "@/components/support/support-tabs";
import { getMe } from "@/lib/session";

const WHEN = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});

export const metadata: Metadata = { title: "Staff candidate" };

const SUFFIX: Record<number, string> = { 1: "st", 2: "nd", 3: "rd" };

function ordinal(n: number): string {
	const teen = n % 100 >= 11 && n % 100 <= 13;
	return `${n}${teen ? "th" : (SUFFIX[n % 10] ?? "th")}`;
}

export default async function CandidatePage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const [res, me] = await Promise.all([
		load<CandidateDetail>(`/api/support/candidates/${id}`),
		getMe(),
	]);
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
				<section className="bg-card overflow-hidden rounded-3xl">
					<div className={`space-y-4 p-6 sm:p-8 ${role?.tone.soft ?? ""}`}>
						<div className="flex items-center gap-4">
							<PersonAvatar className="size-20 sm:size-24" person={c.person} />
							<div className="min-w-0 space-y-1.5">
								<PositionChip position={c.position} />
								<h1 className="font-display text-[clamp(1.9rem,7vw,3rem)] leading-[0.95] font-extrabold text-balance uppercase">
									<PlayerName context="profile" nameColor={c.person.nameColor}>
										{c.person.name}
									</PlayerName>
								</h1>
								<p className="text-muted-foreground text-sm">
									{candidateFacts(c).join(" · ")}
								</p>
							</div>
						</div>
						<blockquote className="text-lg leading-relaxed whitespace-pre-line">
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
						<section className="bg-destructive/10 space-y-3 rounded-3xl p-5">
							<h2 className={`flex items-center gap-2 ${SIDE_TITLE}`}>
								<ShieldAlertIcon className="text-destructive size-4" /> Staff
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
											className="bg-tint space-y-1 rounded-2xl p-3"
											key={`${k.person.id}-${k.createdAt}`}
										>
											<p className="text-sm font-medium">
												{k.person.name}{" "}
												<span className="text-muted-foreground text-xs font-normal">
													{WHEN.format(new Date(k.createdAt))}
												</span>
											</p>
											<p className="text-sm whitespace-pre-line">{k.reason}</p>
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

					<section className="bg-card space-y-3 rounded-3xl p-5">
						<h2 className={SIDE_TITLE}>Who backs {c.person.name}</h2>
						{supporterList.length > 0 ? (
							<ul className="space-y-3">
								{supporterList.map((s) => (
									<li className="flex gap-3" key={s.person.id}>
										<PersonAvatar person={s.person} />
										<div className="min-w-0">
											<p className="truncate text-sm font-medium">
												{s.person.name}{" "}
												<span className="text-muted-foreground text-xs font-normal">
													Level {s.person.level}
												</span>
											</p>
											{s.note ? (
												<p className="text-sm">{s.note}</p>
											) : (
												<p className="text-muted-foreground text-xs">
													Backed on {WHEN.format(new Date(s.createdAt))}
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
