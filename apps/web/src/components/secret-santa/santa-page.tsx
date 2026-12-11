"use client";

import "./secret-santa.css";

import type {
	SantaEventView,
	SantaState,
	SantaViewer,
} from "@hype/contracts/secret-santa";
import type { CSSProperties, ReactNode } from "react";

import { PageContainer } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { SignInRequired } from "@/components/site/sign-in-required";
import { SkeletonOf } from "@/components/site/skullet";
import { XMAS } from "@/components/xmas/shared/season";
import { formatNumber } from "@/lib/format";

import { missingText, utcDate, utcStamp } from "./format";
import { HowItWorks } from "./how-it-works";
import { MatchedDesk } from "./matched-desk";
import { ParcelArt } from "./parcel-art";
import { SAMPLE_SANTA_STATE } from "./santa-sample";
import { ConfirmPanel, NotEligible, Panel, SignupForm } from "./signup-desk";
import { StaffPanel } from "./staff-panel";
import { DeskCountdown, StageStrip } from "./stage-strip";
import type { SantaActions } from "./use-santa";
import { useSantaActions, useSantaState, useServerNow } from "./use-santa";

const PATH = "/secret-santa";

/**
 * The night, the green and the red come from the palette the Christmas pages
 * share (components/xmas/shared), so /advent and this page are one season.
 * Paper, twine and wax shades are this page's own (secret-santa.css).
 */
const PALETTE = {
	"--sd-night": XMAS.sky,
	"--sd-night-deep": XMAS.ink,
	"--sd-on-night": XMAS.snow,
	"--sd-on-night-soft": XMAS.snowShade,
	"--sd-pine": XMAS.green,
	"--sd-wax": XMAS.red,
} as CSSProperties;

/** The page container, carrying the page's colour tokens. */
function Sheet({ children }: { children: ReactNode }) {
	return (
		<div className="sd" style={PALETTE}>
			<PageContainer className="space-y-4">{children}</PageContainer>
		</div>
	);
}

/** One sentence under the title: where the event is. */
function stageLine(event: SantaEventView): string {
	switch (event.stage) {
		case "upcoming":
			return "Sign-ups have not opened yet.";
		case "signup":
			return "Sign-ups are open. Leave a wish note and you are in the draw.";
		case "confirm":
			return "Sign-ups are closed. Everyone who signed up has 24 hours to confirm.";
		case "wrap":
			return event.matched
				? "Players are matched. Time to wrap."
				: "Confirmation is closed. Players are being matched.";
		case "final":
			return event.relinked
				? "Gift submissions are closed. Re-matched players can still change their gift."
				: "Gift submissions are closed. Gifts are being sorted.";
		case "waiting":
			return "Every gift is final. The parcels wait for Christmas.";
		case "open":
			return "Merry Christmas. Parcels can be opened.";
		case "cancelled":
			return "This event was cancelled.";
		default:
			return "This event is over. See you next December.";
	}
}

/** The desk: title, countdown, the parcel and the row of postmarks. */
function Desk({
	event,
	viewer,
	now,
}: {
	event: SantaEventView;
	viewer: SantaViewer | null;
	now: number;
}) {
	const paper = viewer?.outgoing?.paper ?? viewer?.incoming?.paper ?? "kraft";
	const sealed =
		viewer?.outgoing?.state === "wrapped" || Boolean(viewer?.incoming);
	return (
		<header className="overflow-hidden rounded-3xl">
			<div className="sd-desk grid items-end gap-6 px-5 pt-7 sm:px-8 sm:pt-9 md:grid-cols-[minmax(0,1fr)_15rem]">
				<div className="min-w-0 pb-2 md:pb-20">
					<p className="sd-desk-soft font-semibold text-sm">
						titan.tf, December {event.year}
					</p>
					<h1 className="mt-1 text-balance font-display font-extrabold text-[clamp(2.5rem,12vw,4.5rem)] uppercase leading-[0.9]">
						Secret Santa
					</h1>
					<p className="mt-3 max-w-md text-[15px]">{stageLine(event)}</p>
					<div className="mt-6">
						<DeskCountdown event={event} now={now} />
					</div>
				</div>
				<ParcelArt
					className="mx-auto w-44 md:w-full"
					paper={paper}
					sealed={sealed}
				/>
			</div>
			<div className="sd-strip px-3 py-5 sm:px-8">
				<StageStrip event={event} />
			</div>
		</header>
	);
}

function Note({ title, children }: { title: string; children: ReactNode }) {
	return (
		<Panel title={title}>
			<div className="max-w-prose space-y-2 text-muted-foreground">
				{children}
			</div>
		</Panel>
	);
}

/** How the event ended for a player who is out of it, or null. */
function outcomeNote(viewer: SantaViewer): ReactNode {
	const state = viewer.entry?.state;
	if (state === "grinch") {
		return (
			<Note title="You gave no gift">
				<p>
					You were matched and wrapped nothing before gift submissions closed,
					so there is no gift for you this year.
				</p>
				<p className="font-semibold text-foreground">
					{viewer.banUntil
						? `You cannot take part in Secret Santa until ${utcDate(viewer.banUntil)}.`
						: "Staff lifted your Secret Santa ban: you can join the next event."}
				</p>
			</Note>
		);
	}
	if (state === "solo") {
		return (
			<Note title="Your gift came back">
				<p>
					You were the only player who wrapped a gift, so there was nobody to
					give it to. Your items are back in your inventory.
				</p>
			</Note>
		);
	}
	if (state === "dropped") {
		return (
			<Note title="You were not matched">
				<p>
					You signed up but did not confirm in time, so you were left out of the
					draw. Nothing was taken and there is no penalty. See you next
					December.
				</p>
			</Note>
		);
	}
	return null;
}

/** The panel for a signed-in player who is not matched (or not yet). */
function Unmatched({
	event,
	viewer,
	actions,
}: {
	event: SantaEventView;
	viewer: SantaViewer;
	actions: SantaActions;
}) {
	const outcome = outcomeNote(viewer);
	if (outcome) {
		return outcome;
	}
	if (event.stage === "signup") {
		return viewer.entry || viewer.eligibility.eligible ? (
			<SignupForm actions={actions} event={event} viewer={viewer} />
		) : (
			<NotEligible viewer={viewer} />
		);
	}
	if (event.stage === "confirm" && viewer.entry) {
		return <ConfirmPanel actions={actions} event={event} viewer={viewer} />;
	}
	if (event.stage === "upcoming") {
		return (
			<Note title="Not open yet">
				<p>Sign-ups open on {utcStamp(event.schedule.signupOpensAt)}.</p>
				{viewer.eligibility.missing.map((m) => (
					<p key={m.code}>{missingText(m)}</p>
				))}
			</Note>
		);
	}
	if (viewer.entry) {
		return (
			<Note title="You are in">
				<p>
					Confirmation is closed and players are being matched. This page shows
					who you give to in a moment.
				</p>
			</Note>
		);
	}
	return (
		<Note title="Sign-ups are closed">
			<p>
				{formatNumber(event.joinedCount)} players are taking part this year.
				Sign-ups for the next event open in December.
			</p>
			{viewer.banUntil ? (
				<p>
					You cannot take part in Secret Santa until {utcDate(viewer.banUntil)}.
				</p>
			) : null}
		</Note>
	);
}

function StageBody({
	event,
	viewer,
	actions,
	now,
}: {
	event: SantaEventView;
	viewer: SantaViewer | null;
	actions: SantaActions;
	now: number;
}) {
	if (event.stage === "cancelled") {
		return (
			<Note title="Event cancelled">
				<p>{event.cancelReason || "Staff cancelled this event."}</p>
				<p>
					{viewer?.outgoing?.returnedReason === "cancelled"
						? "The gift you wrapped was unwrapped: its items are back in your inventory."
						: "Nothing was taken from any inventory."}
				</p>
			</Note>
		);
	}
	if (!viewer) {
		return (
			<SignInRequired
				callbackURL={PATH}
				description={
					event.stage === "signup"
						? "Sign in with Steam to sign up for Secret Santa."
						: "Sign in with Steam to see your side of Secret Santa."
				}
				title="Sign in to take part"
			/>
		);
	}
	if (viewer.entry?.state === "matched") {
		return (
			<MatchedDesk actions={actions} event={event} now={now} viewer={viewer} />
		);
	}
	return <Unmatched actions={actions} event={event} viewer={viewer} />;
}

/** The event (desk, the player's part, how it works), or the no-event note. */
function SantaBody({
	event,
	viewer,
	actions,
	now,
}: {
	event: SantaEventView | null;
	viewer: SantaViewer | null;
	actions: SantaActions;
	now: number;
}) {
	if (!event) {
		return (
			<Panel title="Secret Santa">
				<h1 className="sr-only">Secret Santa</h1>
				<p className="max-w-prose text-muted-foreground">
					There is no Secret Santa event right now. It runs every December:
					sign-ups open on 1 December.
				</p>
			</Panel>
		);
	}
	return (
		<>
			<Desk event={event} now={now} viewer={viewer} />
			<StageBody actions={actions} event={event} now={now} viewer={viewer} />
			<HowItWorks event={event} />
		</>
	);
}

/** The whole page. `initial` is the state the server rendered with. */
export function SantaPage({
	initial,
	staffThreadId,
}: {
	initial: SantaState | null;
	/** `?thread=` from a report ticket: staff see that chat. */
	staffThreadId: string | null;
}) {
	const query = useSantaState(initial);
	const actions = useSantaActions();
	const state = query.data;
	const now = useServerNow(state?.now ?? new Date(0).toISOString());
	if (!state && query.error) {
		return (
			<Sheet>
				<QueryError
					error={query.error}
					onRetry={query.refetch}
					title="Couldn't load Secret Santa"
				/>
			</Sheet>
		);
	}
	return (
		<Sheet>
			<SkeletonOf
				data={state}
				label="Loading Secret Santa"
				sample={SAMPLE_SANTA_STATE}
			>
				{({ event, now: serverNow, viewer }, isSample) => (
					<div className="space-y-4">
						<SantaBody
							actions={actions}
							event={event}
							now={isSample ? Date.parse(serverNow) : now}
							viewer={viewer}
						/>
						{viewer?.staff ? (
							<StaffPanel event={event} threadId={staffThreadId} />
						) : null}
					</div>
				)}
			</SkeletonOf>
		</Sheet>
	);
}
