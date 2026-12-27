"use client";

import { opensNewTab } from "@hype/contracts/own-site";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	ArrowUpRightIcon,
	Settings2Icon,
	Volume2Icon,
	VolumeXIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Num } from "@/components/core/num";
import { BotAvatar, BotTag } from "@/components/social/news/bot-mark";
import { useNewsLinks } from "@/components/social/news/news-links";
import {
	displayHost,
	externalHref,
	newsLinkProps,
} from "@/components/social/news/news-logic";
import type { BotProfile, NewsPost } from "@/components/social/news/types";
import { countLabel, formatDayUtc } from "@/lib/format";

function Fact({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div className="min-w-0">
			<dd className="whitespace-nowrap font-display font-extrabold text-xl tabular-nums leading-none sm:text-2xl">
				{value}
			</dd>
			<dt className="mt-1 text-(--news-soft) text-xs">{label}</dt>
		</div>
	);
}

/** One plain line under the masthead: why the bot is quiet or hidden. */
function statusNote(profile: BotProfile): string | null {
	if (profile.status === "ended") {
		return "This feed has ended. The bot posts nothing new; its old posts stay.";
	}
	if (profile.status === "paused") {
		return "Paused by staff. It posts nothing until staff turn it back on.";
	}
	if (profile.muted) {
		return "You muted this bot. Its posts are hidden from your feed, and still show here.";
	}
	return null;
}

function MuteButton({
	profile,
	pending,
	onMuteChange,
}: {
	profile: BotProfile;
	pending: boolean;
	onMuteChange: (muted: boolean) => void;
}) {
	return (
		<Button
			aria-pressed={profile.muted}
			busy={pending}
			onClick={() => onMuteChange(!profile.muted)}
			variant={profile.muted ? "outline" : "default"}
		>
			{profile.muted ? <Volume2Icon /> : <VolumeXIcon />}
			{profile.muted ? "Unmute" : "Mute"}
		</Button>
	);
}

/**
 * A news bot's small profile: what it is, where its posts come from, its
 * latest posts and the mute button. A bot has no level, no play time and no
 * inventory, so none of the player profile is here.
 */
export function BotProfileView({
	profile,
	signedIn,
	mutePending = false,
	onMuteChange,
	renderPost,
}: {
	profile: BotProfile;
	signedIn: boolean;
	mutePending?: boolean;
	onMuteChange: (muted: boolean) => void;
	renderPost: (post: NewsPost) => ReactNode;
}) {
	const links = useNewsLinks();
	const { bot } = profile;
	const host = displayHost(profile.siteUrl) ?? "its source";
	const site = externalHref(profile.siteUrl);
	const note = statusNote(profile);
	return (
		<div>
			<header className="news-clip mx-4 mt-5 px-4 pt-6 pb-4 sm:px-5">
				<div className="flex flex-wrap items-start gap-x-4 gap-y-3">
					<BotAvatar bot={bot} size="lg" />
					<div className="min-w-0 flex-1 basis-48">
						<h1 className="text-balance font-display font-extrabold text-[clamp(1.5rem,7vw,2.25rem)] uppercase leading-[0.95]">
							{bot.name}
						</h1>
						<p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
							<BotTag />
							{site ? (
								<a
									className="inline-flex items-center gap-0.5 font-semibold underline-offset-2 hover:underline"
									href={site}
									{...newsLinkProps(site)}
								>
									{host}
									{opensNewTab(site) ? (
										<>
											<ArrowUpRightIcon
												aria-hidden="true"
												className="size-3.5"
											/>
											<span className="sr-only"> (opens in a new tab)</span>
										</>
									) : null}
								</a>
							) : null}
						</p>
					</div>
					<div className="flex flex-wrap gap-2">
						{profile.canManage ? (
							<Button
								nativeButton={false}
								render={<Link href={links.admin as Route} />}
								variant="outline"
							>
								<Settings2Icon /> Manage feed
							</Button>
						) : null}
						{signedIn ? (
							<MuteButton
								onMuteChange={onMuteChange}
								pending={mutePending}
								profile={profile}
							/>
						) : null}
					</div>
				</div>
				<div className="news-clip-foot mt-4 space-y-1.5 pt-3 text-[15px] leading-snug">
					{profile.about ? <p>{profile.about}</p> : null}
					<p className="text-(--news-soft)">
						This account is a bot. It posts headlines from {host} on its own, at
						most {profile.dailyCap} a day. Nobody at {host} reads the replies
						here.
					</p>
					{signedIn ? null : (
						<p className="text-(--news-soft)">
							Sign in with Steam to mute this bot.
						</p>
					)}
				</div>
				<dl className="news-clip-foot mt-3 grid grid-cols-[auto_auto_1fr] gap-x-6 pt-3 sm:grid-cols-3">
					<Fact label="Posts" value={<Num value={profile.postCount} />} />
					<Fact label="A day at most" value={String(profile.dailyCap)} />
					<Fact
						label="First post"
						value={
							profile.firstPostAt
								? formatDayUtc(profile.firstPostAt)
								: "None yet"
						}
					/>
				</dl>
			</header>
			{note ? (
				<p
					className="mx-4 mt-3 rounded-2xl bg-muted/60 px-4 py-3 text-sm"
					role="status"
				>
					{note}
				</p>
			) : null}
			<section aria-labelledby="bot-latest">
				<div className="flex items-baseline gap-2 px-4 pt-6 pb-1">
					<h2 className="font-bold text-[15px]" id="bot-latest">
						Latest posts
					</h2>
					{profile.latest.length > 0 ? (
						<span className="text-muted-foreground text-xs">
							{countLabel(profile.latest.length, "post")} shown
						</span>
					) : null}
				</div>
				{profile.latest.length > 0 ? (
					profile.latest.map(renderPost)
				) : (
					<Empty>
						<EmptyHeader>
							<EmptyTitle>No posts yet</EmptyTitle>
							<EmptyDescription>
								This bot posts when {host} publishes something new.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				)}
			</section>
		</div>
	);
}
