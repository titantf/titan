"use client";

// The profile's "Worn in game" card: what a player last wore on our servers,
// as a live 3D figure on their backdrop, with a switch between the classes
// they have a look for. The looks come from the game servers
// (GET /api/worn-look/players/:steamId). The player can hide the card and
// change the backdrop from it.

import type {
	WornClassLook,
	WornHideResult,
	WornLooks,
} from "@hype/contracts/worn-look";
import type { MercSpec } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ClassIcon } from "@/components/core/class-icon";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { BackdropArt } from "@/components/flair/art";
import { ownerAttr } from "@/components/flair/flair-owner";
import { RelativeTime } from "@/components/site/relative-time";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { LoadingBox } from "@/components/site/skullet";
import { classTitle } from "@/components/tf2/classes";
import { MercStageView } from "@/components/tf2/merc-stage-late";
import type { MercStageState } from "@/components/tf2/merc-stage-view";
import { MercStill } from "@/components/tf2/merc-still";
import { useCatalog } from "@/components/tf2/use-catalog";
import { useStill3d } from "@/hooks/use-lite";
import { useUsable } from "@/hooks/use-usable";
import { api } from "@/lib/api-client";
import { useInstantSave } from "@/lib/instant-save";
import { useReached } from "./use-reached";
import { wornNames, wornSpec } from "./worn-spec";

const BackdropPicker = dynamic(
	() => import("./backdrop-picker").then((m) => m.BackdropPicker),
	{ ssr: false }
);

/**
 * The lit stage: the team wall or the worn backdrop, and the figure. A still
 * of the class stands there until the page is usable and the figure is in.
 */
function WornStage({
	backdrop,
	failed: noModels,
	look,
	name,
	spec,
	steamId,
}: {
	backdrop: string | null;
	/** The item catalog did not load, so there is no figure to draw. */
	failed: boolean;
	look: WornClassLook;
	name: string;
	spec: MercSpec | null;
	steamId: string;
}) {
	const { hold, offer, show } = useStill3d();
	const usable = useUsable();
	const [stage, setStage] = useState<MercStageState>("loading");
	/** A figure has stood here: from then on a change waits behind the box. */
	const [drawn, setDrawn] = useState(false);
	const onState = (next: MercStageState) => {
		setStage(next);
		if (next === "ready") {
			setDrawn(true);
		}
	};
	// The last figure stays on the stage while the next class's catalog
	// loads, so the canvas is made once.
	const [shown, setShown] = useState<MercSpec | null>(null);
	useEffect(() => {
		if (spec) {
			setShown(spec);
		}
	}, [spec]);
	const failed = !offer && (noModels || stage === "failed");
	const loading =
		!(failed || offer) &&
		(hold || shown !== spec || !spec || stage === "loading");
	return (
		<div className="worn-stage worn-card-stage" data-team={look.team}>
			<span aria-hidden="true" className="worn-stage-floor" />
			{backdrop ? (
				<span
					className="worn-card-backdrop"
					data-flair-context="profile"
					data-flair-owner={ownerAttr(steamId)}
				>
					<BackdropArt id={backdrop} />
				</span>
			) : null}
			{offer || (loading && !drawn) ? (
				<div className="worn-card-cover">
					<MercStill
						cls={look.class}
						label={`${name} played ${classTitle(look.class)}`}
						team={look.team}
					/>
				</div>
			) : null}
			{offer ? <ShowIn3dButton onClick={show} /> : null}
			{shown && usable && !(failed || hold) ? (
				<MercStageView
					className="worn-card-canvas"
					label={`${name} as ${classTitle(shown.cls)}, as worn in game`}
					onState={onState}
					spec={shown}
				/>
			) : null}
			{loading ? (
				<>
					{drawn ? (
						<LoadingBox
							className="worn-card-cover"
							height="100%"
							radius={0}
							width="100%"
						/>
					) : null}
					<span className="sr-only" role="status">
						Loading the 3D model
					</span>
				</>
			) : null}
			{loading || failed || offer ? null : (
				<p className="worn-stage-hint">Drag to turn, tap to jump</p>
			)}
			{failed ? (
				<div className="worn-card-failed">
					<span className="worn-card-failed-face">
						<ClassIcon className="size-12" onDark tfClass={look.class} />
					</span>
					<p>The 3D model could not be drawn here.</p>
				</div>
			) : null}
		</div>
	);
}

/** What the figure wears, by name; a line of the same height while loading. */
function WornItems({
	loading,
	look,
	names,
}: {
	loading: boolean;
	look: WornClassLook;
	names: string[];
}) {
	if (loading && look.items.length > 0) {
		return <LoadingBox height="1rem" radius={6} width="60%" />;
	}
	if (names.length === 0) {
		return null;
	}
	return (
		<ul className="text-muted-foreground text-xs leading-5">
			{names.map((item) => (
				<li className="truncate" key={item}>
					{item}
				</li>
			))}
		</ul>
	);
}

/** The owner's controls: the backdrop, and whether others see the card. */
function OwnerControls({
	hidden: saved,
	onBackdrop,
	onHidden,
}: {
	hidden: boolean;
	onBackdrop: () => void;
	onHidden: (hidden: boolean) => void;
}) {
	const router = useRouter();
	const hide = useInstantSave<boolean, WornHideResult>({
		failed: (next) =>
			next ? "Others can still see the card" : "The card is still hidden",
		onSaved: (result) => onHidden(result.hidden),
		// The server drew the card: Back would bring it as it was before.
		refresh: () => router.refresh(),
		save: (next) => api.put<WornHideResult>("/api/worn-look", { hidden: next }),
		scope: ["worn-look-hidden"],
		// No query holds it: the card shows the tap itself.
		views: [],
	});
	const hidden = hide.isPending ? hide.variables : saved;
	return (
		<div className="space-y-2">
			<div className="flex flex-wrap gap-2">
				<Button
					className="flex-1"
					onClick={onBackdrop}
					size="sm"
					variant="outline"
				>
					Change backdrop
				</Button>
				<Button
					className="flex-1"
					onClick={() => hide.mutate(!hidden)}
					size="sm"
					variant="outline"
				>
					{hidden ? "Show to others" : "Hide from others"}
				</Button>
			</div>
			{hidden ? (
				<p className="text-muted-foreground text-xs">
					Hidden. Only you can see this card.
				</p>
			) : null}
		</div>
	);
}

/** `worn` without a look draws nothing: the profile then has no card. */
export function WornInGameCard({
	backdrop: wornBackdrop = null,
	name,
	own = false,
	steamId,
	worn,
}: {
	/** Id of the Flair backdrop the player wears. */
	backdrop?: string | null;
	name: string;
	own?: boolean;
	steamId: string;
	worn: WornLooks;
}) {
	const [look] = worn.looks;
	return look ? (
		<WornCard
			backdrop={wornBackdrop}
			first={look}
			name={name}
			own={own}
			steamId={steamId}
			worn={worn}
		/>
	) : null;
}

function WornCard({
	backdrop: initialBackdrop,
	first,
	name,
	own,
	steamId,
	worn,
}: {
	backdrop: string | null;
	first: WornClassLook;
	name: string;
	own: boolean;
	steamId: string;
	worn: WornLooks;
}) {
	const router = useRouter();
	const [picked, setPicked] = useState(first.class);
	const [backdrop, setBackdrop] = useState(initialBackdrop);
	// One put on elsewhere on the page comes with the page's own refresh.
	const [served, setServed] = useState(initialBackdrop);
	if (served !== initialBackdrop) {
		setServed(initialBackdrop);
		setBackdrop(initialBackdrop);
	}
	const [hidden, setHidden] = useState(worn.hidden);
	const [picking, setPicking] = useState(false);
	const pickerMounted = useOpenedOnce(picking);
	const look = worn.looks.find((l) => l.class === picked) ?? first;
	const card = useRef<HTMLDivElement>(null);
	const { catalog, state } = useCatalog(look.class, useReached(card));
	const spec = useMemo(
		() => (catalog ? wornSpec(catalog, look, worn.wardrobe) : null),
		[catalog, look, worn.wardrobe]
	);
	const names = useMemo(
		() => (catalog ? wornNames(catalog, look) : []),
		[catalog, look]
	);
	return (
		<Card ref={card} size="sm">
			<CardHeader>
				<CardTitle>Worn in game</CardTitle>
			</CardHeader>
			<CardContent className="space-y-3">
				<WornStage
					backdrop={backdrop}
					failed={state === "failed"}
					look={look}
					name={name}
					spec={spec}
					steamId={steamId}
				/>
				{worn.looks.length > 1 ? (
					<fieldset className="worn-stage-row">
						<legend className="sr-only">Class</legend>
						{worn.looks.map((l) => (
							<button
								aria-pressed={l.class === look.class}
								className="worn-chip worn-chip-flat"
								key={l.class}
								onClick={() => setPicked(l.class)}
								type="button"
							>
								{classTitle(l.class)}
							</button>
						))}
					</fieldset>
				) : null}
				<div className="space-y-1">
					<p className="font-medium text-sm">
						{classTitle(look.class)}
						<RelativeTime
							className="ml-1.5 font-normal text-muted-foreground text-xs"
							date={look.seenAt}
							prefix="seen"
							withTitle
						/>
					</p>
					<WornItems loading={state === "loading"} look={look} names={names} />
				</div>
				{own ? (
					<OwnerControls
						hidden={hidden}
						onBackdrop={() => setPicking(true)}
						onHidden={setHidden}
					/>
				) : null}
			</CardContent>
			{own && pickerMounted ? (
				<BackdropPicker
					onOpenChange={setPicking}
					onWorn={(id) => {
						setBackdrop(id);
						// The avatar in the header wears it too.
						router.refresh();
					}}
					open={picking}
					spec={spec}
					team={look.team}
				/>
			) : null}
		</Card>
	);
}
