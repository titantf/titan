import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { ExternalLinkIcon, UserIcon } from "lucide-react";

import { needsAge } from "../lib/age";
import { formatCredits, formatNumber } from "../lib/format";
import { latestNotes } from "../lib/home";
import { RELEASE_NOTES } from "../lib/home-assets";
import { useAccount, useAppInfo, useServers } from "../lib/queries";
import { playedServer } from "../lib/servers";
import { openSitePage } from "../lib/site-pages";
import type { Account } from "../lib/types";
import { AnswerAge } from "./age-question";
import { AuthorAvatar, authorOf } from "./chat-author";
import { CurrencyFigure } from "./currency-figure";
import { Figure, HomeCard, OpenPage } from "./home-card";
import { LevelChip } from "./level-chip";
import { RetryButton } from "./load-error";
import { useSignIn } from "./sign-in-prompt";

function SignedOut() {
	const signIn = useSignIn();
	if (signIn.waiting) {
		return (
			<>
				<p className="text-sm leading-snug">
					Sign in on titan.tf. This window picks it up when you're done.
				</p>
				<div className="flex flex-wrap gap-2">
					<Button
						className="rounded-full"
						disabled={signIn.pending}
						onClick={signIn.reopen}
						variant="secondary"
					>
						<ExternalLinkIcon data-icon="inline-start" />
						Open browser again
					</Button>
					<Button
						className="rounded-full"
						onClick={signIn.cancel}
						variant="ghost"
					>
						Cancel
					</Button>
				</div>
			</>
		);
	}
	return (
		<>
			<p className="text-muted-foreground text-sm leading-snug">
				Sign in to see your level, credits and notifications here.
			</p>
			<div>
				<Button
					className="h-9 rounded-full bg-brand px-4 font-semibold text-brand-foreground hover:bg-brand/90 has-data-[icon=inline-start]:pl-4"
					disabled={signIn.pending}
					onClick={signIn.start}
				>
					<UserIcon data-icon="inline-start" />
					Sign in with Titan
				</Button>
			</div>
		</>
	);
}

/**
 * "Playing on" (#758): the server the game session says this account is on,
 * with its map and site page when the server list has it.
 */
function PlayingOn({ playing }: { playing: NonNullable<Account["playing"]> }) {
	const servers = useServers();
	const listed = playedServer(servers.data, playing.address);
	const map = listed?.state?.mapName || listed?.state?.map;
	return (
		<div className="flex min-w-0 items-center gap-3">
			<span
				aria-hidden="true"
				className="size-2 shrink-0 rounded-full bg-success"
			/>
			<p className="min-w-0 flex-1 truncate text-sm leading-snug">
				Playing on <span className="font-semibold">{playing.server}</span>
				{map ? <span className="text-muted-foreground"> · {map}</span> : null}
			</p>
			{listed ? (
				<Button
					className="shrink-0 rounded-full"
					onClick={() => openSitePage(`/servers/${listed.serverId}`)}
					size="sm"
					variant="secondary"
				>
					Server page
				</Button>
			) : null}
		</div>
	);
}

function SignedIn({ me }: { me: Account }) {
	const { credits = 0 } = me.balances;
	const unread = me.unreadNotifications;
	const progress = me.levelProgress;
	return (
		<>
			<div className="flex min-w-0 items-center gap-4">
				<AuthorAvatar author={authorOf(me)} className="size-12" />
				<div className="min-w-0">
					<p className="truncate font-semibold text-lg leading-tight">
						{me.user.name}
					</p>
					<LevelChip className="mt-1" level={me.level} long />
					{typeof progress === "number" ? (
						<div
							aria-label={`Level ${me.level} progress`}
							aria-valuemax={100}
							aria-valuemin={0}
							aria-valuenow={Math.round(progress * 100)}
							className="mt-2 h-1 w-38 max-w-full overflow-hidden rounded-full bg-muted"
							role="progressbar"
						>
							<div
								className="h-full rounded-full bg-brand"
								style={{ width: `${progress * 100}%` }}
							/>
						</div>
					) : null}
				</div>
			</div>
			{me.playing ? <PlayingOn playing={me.playing} /> : null}
			{needsAge(me) ? (
				<AnswerAge />
			) : (
				<dl className="flex flex-wrap gap-x-10 gap-y-3">
					<Figure
						label="credits"
						value={
							<CurrencyFigure
								currency="credits"
								value={formatCredits(credits)}
							/>
						}
					/>
					<Figure
						label={unread === 1 ? "new notification" : "new notifications"}
						strong={unread > 0}
						value={formatNumber(unread)}
					/>
				</dl>
			)}
		</>
	);
}

/**
 * Signed in: level, the server being played on, credits, unread
 * notifications. Signed out: sign in.
 */
export function AccountCard({ onGo }: { onGo: (page: string) => void }) {
	const account = useAccount();
	const me = account.data;
	let body = <Skeleton className="h-28" />;
	// A failed load is not "signed out" (see the Account page).
	if (account.isError && me === undefined) {
		body = (
			<>
				<p className="text-sm">Can't reach Titan. You're still signed in.</p>
				<div>
					<RetryButton query={account} size="default" variant="secondary" />
				</div>
			</>
		);
	} else if (me) {
		body = <SignedIn me={me} />;
	} else if (me === null) {
		body = <SignedOut />;
	}
	return (
		<HomeCard
			action={
				me ? <OpenPage label="Open" onClick={() => onGo("account")} /> : null
			}
			title="Account"
		>
			{body}
		</HomeCard>
	);
}

/** The release notes of the launcher version running. */
export function NewsCard() {
	const info = useAppInfo();
	const notes = latestNotes(RELEASE_NOTES, info.data?.version);
	if (!notes) {
		return null;
	}
	return (
		<HomeCard
			action={
				<span className="rounded-full bg-tint px-3 py-1 font-semibold text-xs">
					Launcher {notes.version}
				</span>
			}
			title="What's new"
		>
			<ul className="space-y-2.5 text-[15px] leading-snug">
				{notes.items.map((item) => (
					<li className="flex gap-3" key={item}>
						<span
							aria-hidden="true"
							className="mt-[0.45em] size-1.5 shrink-0 rounded-full bg-brand"
						/>
						<span className="min-w-0">{item}</span>
					</li>
				))}
			</ul>
		</HomeCard>
	);
}
