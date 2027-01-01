"use client";

import "./secret-santa.css";

import type {
	SantaEventView,
	SantaState,
	SantaViewer,
} from "@hype/contracts/secret-santa";
import { type ReactNode, Suspense } from "react";
import { PageContainer } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { SignInRequired } from "@/components/site/sign-in-required";
import { SkeletonOf } from "@/components/site/skullet";
import { useShownZone } from "@/hooks/use-viewer-zone";

import { DeskCountdown } from "./desk-countdown";
import { stageLine, stampText } from "./format";
import { GiftDesk } from "./gift-desk";
import { HowItWorks } from "./how-it-works";
import { SANTA_PALETTE } from "./palette";
import { Note, Panel } from "./panel";
import { SantaGift3D } from "./santa-gift-3d";
import { SAMPLE_SANTA_STATE } from "./santa-sample";
import { StaffPanel } from "./staff-panel";
import { StaffOpeningPreview } from "./staff-preview";
import {
	type SantaActions,
	useSantaActions,
	useSantaState,
	useServerNow,
} from "./use-santa";

const PATH = "/secret-santa";

/** The page container, carrying the page's colour tokens. */
function Sheet({ children }: { children: ReactNode }) {
	return (
		<div className="sd" style={SANTA_PALETTE}>
			<PageContainer className="space-y-4">{children}</PageContainer>
		</div>
	);
}

/** The desk: title, countdown and the parcel. */
function Desk({
	event,
	viewer,
	now,
}: {
	event: SantaEventView;
	viewer: SantaViewer | null;
	now: number;
}) {
	const zone = useShownZone();
	const paper = viewer?.incoming?.paper ?? viewer?.outgoing?.paper ?? "candy";
	const sealed =
		viewer?.incoming?.state === "wrapped" ||
		viewer?.outgoing?.state === "wrapped" ||
		!viewer?.outgoing;
	return (
		<header className="@container overflow-hidden rounded-3xl">
			<div className="sd-desk grid @2xl:grid-cols-[minmax(0,1fr)_15rem] items-end gap-6 px-5 pt-7 pb-3 sm:px-8 sm:pt-9">
				<div className="min-w-0 @2xl:pb-20 pb-2">
					<p className="sd-desk-soft font-semibold text-sm">
						titan.tf, December {event.year}
					</p>
					<h1 className="mt-1 text-balance font-display font-extrabold text-[clamp(2.5rem,12cqw,4.5rem)] uppercase leading-[0.9]">
						Secret Santa
					</h1>
					<p className="mt-3 max-w-md text-[15px]">
						{stageLine(event.stage, stampText(event.schedule.opensAt, zone))}
					</p>
					<div className="mt-6">
						<DeskCountdown event={event} now={now} />
					</div>
				</div>
				<SantaGift3D
					className="mx-auto @2xl:[--p3-size:14rem] [--p3-size:10rem]"
					paper={paper}
					phase={viewer?.incoming?.canOpen ? "waiting" : "still"}
					sealed={sealed}
				/>
			</div>
		</header>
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
						? "Your gift came back: its items are in your inventory."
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
					event.stage === "join"
						? "Sign in with Steam to put in a gift."
						: "Sign in with Steam to see your side of Secret Santa."
				}
				title="Sign in to take part"
			/>
		);
	}
	return <GiftDesk actions={actions} event={event} now={now} viewer={viewer} />;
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
					joining opens on 1 December.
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
export function SantaPage({ initial }: { initial: SantaState | null }) {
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
						{event && viewer?.staff && !isSample ? (
							<Suspense fallback={null}>
								<StaffOpeningPreview event={event} viewer={viewer} />
							</Suspense>
						) : null}
						{viewer?.staff ? <StaffPanel event={event} /> : null}
					</div>
				)}
			</SkeletonOf>
		</Sheet>
	);
}
