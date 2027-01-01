"use client";

import { CheckCircle2Icon, XCircleIcon } from "lucide-react";
import { Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { SkeletonOf } from "@/components/site/skullet";
import { BotAvatar, BotTag } from "@/components/social/news/bot-mark";
import { NewsClipping } from "@/components/social/news/news-clipping";
import type { NewsBotSummary } from "@/components/social/news/types";
import { countLabel } from "@/lib/format";

import type { FeedTestItem, FeedTestResult } from "./types";

export type TestState =
	| { status: "idle" }
	| { status: "pending"; url: string }
	/** The test ran; `url` is the address it ran for. */
	| { result: FeedTestResult; status: "done"; url: string }
	/** The test itself could not run (network, server). */
	| { message: string; status: "error" };

/**
 * The state once the test of `url` has answered. An answer that comes after
 * another feed's test started is not that feed's answer.
 */
export function answered(
	now: TestState,
	url: string,
	answer: TestState
): TestState {
	return now.status === "pending" && now.url === url ? answer : now;
}

type PreviewBot = Pick<NewsBotSummary, "name" | "picture">;

type TestPassedResult = Extract<FeedTestResult, { ok: true }>;

const sampleItem = (n: number): FeedTestItem => ({
	excerpt:
		"The latest patch notes, a look at what changed and what players found in the first hours after the update went live.",
	link: `https://example.com/news/${n}`,
	picture: null,
	publishedAt: "2026-12-01T12:00:00.000Z",
	seen: n > 2,
	title: "Team Fortress 2 update released with community fixes",
});

/** Layout only, never shown: a passing test while the feed is fetched. */
const SAMPLE_RESULT: TestPassedResult = {
	bytes: 48_000,
	feedPicture: null,
	feedTitle: "Team Fortress 2 news",
	items: [1, 2, 3].map(sampleItem),
	ms: 820,
	notes: [],
	ok: true,
};

function PreviewPost({
	bot,
	item,
	index,
}: {
	bot: PreviewBot;
	item: FeedTestItem;
	index: number;
}) {
	return (
		<li className="flex gap-3">
			<BotAvatar bot={bot} />
			<div className="min-w-0 flex-1">
				<div className="flex items-center justify-between gap-2">
					<span className="inline-flex min-w-0 items-center gap-1.5">
						<span className="truncate font-medium text-sm">
							{bot.name.trim() || "Unnamed feed"}
						</span>
						<BotTag />
					</span>
					<RelativeTime
						className="shrink-0 text-muted-foreground text-xs"
						date={item.publishedAt}
					/>
				</div>
				<NewsClipping
					className="mt-2"
					headingLevel={3}
					id={`feed-test-${index}`}
					item={item}
				/>
				{item.seen ? (
					<p className="mt-1.5 text-muted-foreground text-xs">
						Posted before. A real check skips it.
					</p>
				) : null}
			</div>
		</li>
	);
}

const failBox =
	"flex gap-2.5 rounded-xl bg-destructive/10 px-3.5 py-3 text-destructive";

/**
 * The result of "Test this feed": what the fetch found and the latest items
 * drawn as the posts they would become. A test posts nothing.
 */
export function FeedTestPanel({
	state,
	bot,
}: {
	state: TestState;
	/** Name and picture as they are in the form right now. */
	bot: PreviewBot;
}) {
	if (state.status === "idle") {
		return null;
	}
	const result = state.status === "done" ? state.result : null;
	if (state.status === "pending" || result?.ok) {
		return (
			<SkeletonOf
				data={result?.ok ? result : null}
				label="Fetching the feed"
				sample={SAMPLE_RESULT}
			>
				{(passed, isSample) => (
					<TestPassed
						bot={isSample ? { name: bot.name, picture: null } : bot}
						result={passed}
					/>
				)}
			</SkeletonOf>
		);
	}
	const message =
		state.status === "error" ? state.message : (result?.message ?? "");
	return (
		<div className={failBox} role="alert">
			<XCircleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
			<div className="text-sm">
				<p className="font-semibold">The test failed. Nothing was saved.</p>
				<p>{message}</p>
			</div>
		</div>
	);
}

/** A test that worked: what the fetch found and the posts it would make. */
function TestPassed({
	bot,
	result,
}: {
	bot: PreviewBot;
	result: TestPassedResult;
}) {
	const fresh = result.items.filter((item) => !item.seen).length;
	return (
		<div className="space-y-3">
			<div className="flex gap-2.5 rounded-xl bg-success/10 px-3.5 py-3">
				<CheckCircle2Icon
					aria-hidden="true"
					className="mt-0.5 size-4 shrink-0 text-success"
				/>
				<div className="min-w-0 text-sm" role="status">
					<p className="font-semibold">
						This feed works: {countLabel(result.items.length, "item")}, {fresh}{" "}
						new.
					</p>
					<p className="text-muted-foreground tabular-nums">
						{result.feedTitle} · <Num value={Math.round(result.bytes / 1024)} />{" "}
						KB in {(result.ms / 1000).toFixed(1)} s
					</p>
					{result.notes.length > 0 ? (
						<ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-muted-foreground">
							{result.notes.map((note) => (
								<li key={note}>{note}</li>
							))}
						</ul>
					) : null}
				</div>
			</div>
			<div>
				<h3 className="font-medium text-sm">As they would be posted</h3>
				<p className="text-muted-foreground text-xs">
					A preview only. A new feed posts nothing old: the bot starts with the
					next item the source publishes.
				</p>
			</div>
			{result.items.length > 0 ? (
				<ul className="space-y-4 rounded-xl bg-background p-3">
					{result.items.map((item, index) => (
						<PreviewPost bot={bot} index={index} item={item} key={item.link} />
					))}
				</ul>
			) : (
				<p className="rounded-xl bg-tint px-3.5 py-3 text-muted-foreground text-sm">
					The feed is valid and has no items yet.
				</p>
			)}
		</div>
	);
}
