"use client";

import type {
	DesignerKind,
	DesignerKindId,
} from "@hype/contracts/workshop-designer";
import {
	DESIGNER_KINDS,
	designerKind,
} from "@hype/contracts/workshop-designer";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useCallback, useId, useRef, useState } from "react";

import { useMe } from "@/hooks/use-me";

import { DesignPreview } from "./design-preview";
import type { DesignState } from "./designer-state";
import {
	designProblem,
	EDITOR_ID,
	functionPreview,
	INITIAL_DESIGN,
	itemNameOf,
	kindColor,
	previewValues,
	suggestedName,
} from "./designer-state";
import { DesignItemCard, QualityPicker } from "./item-card";
import { ChatDyeEditor, NameDyeEditor, TextKindEditor } from "./kind-editors";
import type { SoundHandle } from "./sound-editor";
import { TagEditor } from "./tag-editor";

// The sound cutter (waveform, sliders, audio decoding) is only for sound
// kinds and the submit step sits below the fold, so both load as their own
// chunks; the server still renders the submit step.
const SoundEditor = dynamic(
	() => import("./sound-editor").then((m) => m.SoundEditor),
	{ loading: () => <Skeleton className="h-40" />, ssr: false }
);
const SubmitStep = dynamic(
	() => import("./submit-step").then((m) => m.SubmitStep),
	{ loading: () => <Skeleton className="h-24" /> }
);

const HEADING = "font-display font-extrabold text-lg uppercase leading-tight";
const PANEL = "rounded-xl bg-card p-4 sm:p-5";

const LOOK_KINDS = DESIGNER_KINDS.filter((kind) => kind.needs !== "sound");
const SOUND_KINDS = DESIGNER_KINDS.filter((kind) => kind.needs === "sound");

function KindGroup({
	current,
	kinds,
	onPick,
	title,
}: {
	current: DesignerKindId;
	kinds: readonly DesignerKind[];
	onPick: (id: DesignerKindId) => void;
	title: string;
}) {
	return (
		<fieldset>
			<legend className="mb-2 font-medium text-muted-foreground text-sm">
				{title}
			</legend>
			<div className="flex flex-wrap gap-1.5">
				{kinds.map((kind) => (
					<button
						aria-pressed={kind.id === current}
						className={cn(
							"rounded-lg px-3 py-1.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring",
							kind.id === current
								? "bg-brand font-semibold text-brand-foreground"
								: "bg-tint hover:bg-tint-strong"
						)}
						key={kind.id}
						onClick={() => onPick(kind.id)}
						type="button"
					>
						{kind.label}
					</button>
				))}
			</div>
		</fieldset>
	);
}

/** The art's colour: one hex, or `red,blu` for a Name Dye. */
const artColor = (state: DesignState, kind: DesignerKind): string =>
	kind.needs === "team-colors"
		? `${state.dyeRed},${state.dyeBlu}`
		: kindColor(state, kind);

function Editor({
	kind,
	state,
	update,
}: {
	kind: DesignerKind;
	state: DesignState;
	update: (patch: Partial<DesignState>) => void;
}): ReactNode {
	switch (kind.needs) {
		case "tag":
			return <TagEditor state={state} update={update} />;
		case "text":
			return <TextKindEditor kind={kind} state={state} update={update} />;
		case "team-colors":
			return <NameDyeEditor kind={kind} state={state} update={update} />;
		case "color":
			return <ChatDyeEditor kind={kind} state={state} update={update} />;
		default:
			return null;
	}
}

/**
 * The Item Designer: pick a kind, make it, see (or hear) it as the game
 * will show it, download it, submit it.
 */
export function ItemDesigner() {
	const nameId = useId();
	const [state, setState] = useState<DesignState>(INITIAL_DESIGN);
	const [hasSound, setHasSound] = useState(false);
	const sound = useRef<SoundHandle | null>(null);
	const { data: me } = useMe();
	const update = useCallback(
		(patch: Partial<DesignState>) =>
			setState((previous) => ({ ...previous, ...patch })),
		[]
	);
	const kind = designerKind(state.kindId);
	const isSound = kind.needs === "sound";
	const playerName = me?.user.name || "Player";
	const itemName = itemNameOf(state, kind);
	const problem = designProblem(state, kind, hasSound);
	const fn = functionPreview(state, kind);

	const card = (
		<DesignItemCard
			artColor={artColor(state, kind)}
			kind={kind}
			name={kind.needs === "tag" ? state.tagText : itemName}
			quality={state.quality}
		/>
	);

	return (
		<div className="space-y-6">
			<section aria-label="What to make" className={cn(PANEL, "space-y-4")}>
				<KindGroup
					current={state.kindId}
					kinds={LOOK_KINDS}
					onPick={(kindId) => update({ kindId })}
					title="Looks: text and colours"
				/>
				<KindGroup
					current={state.kindId}
					kinds={SOUND_KINDS}
					onPick={(kindId) => update({ kindId })}
					title="Sounds: cut from a song"
				/>
				<p className="text-sm">
					<span className="font-semibold">{kind.label}.</span> {kind.blurb}
					{kind.maxSeconds
						? ` At most ${kind.maxSeconds} seconds. ${kind.limitReason ?? ""}`
						: ""}
				</p>
			</section>

			<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
				<section
					aria-label={`Make your ${kind.label}`}
					className={cn(
						PANEL,
						"space-y-6 outline-none focus-visible:ring-3 focus-visible:ring-ring"
					)}
					id={EDITOR_ID}
					tabIndex={-1}
				>
					<h2 className={HEADING}>Make it</h2>
					{kind.needs === "tag" ? null : (
						<div className="grid gap-2">
							<Label htmlFor={nameId}>Item name</Label>
							<Input
								autoComplete="off"
								id={nameId}
								maxLength={80}
								onChange={(event) => update({ itemName: event.target.value })}
								placeholder={suggestedName(state, kind) || `My ${kind.label}`}
								value={state.itemName}
							/>
							{isSound ? (
								<p className="text-muted-foreground text-xs">
									The sound file in the game is named after it.
								</p>
							) : null}
						</div>
					)}
					{isSound ? (
						<SoundEditor
							handle={sound}
							itemName={itemName}
							kind={kind}
							onReady={setHasSound}
						/>
					) : (
						<Editor kind={kind} state={state} update={update} />
					)}
					<QualityPicker
						onChange={(quality) => update({ quality })}
						value={state.quality}
					/>
				</section>

				<aside className="order-first space-y-4 lg:sticky lg:top-20 lg:order-none">
					<h2 className={HEADING}>
						{isSound ? "Your item" : "As the game shows it"}
					</h2>
					<DesignPreview
						kind={kind}
						playerName={playerName}
						values={previewValues(state, kind)}
					/>
					<div className="flex flex-wrap items-start gap-4">
						{card}
						<dl className="min-w-40 flex-1 space-y-2 text-sm">
							<div>
								<dt className="text-muted-foreground text-xs">In the game</dt>
								<dd>{kind.game}</dd>
							</div>
							{fn ? (
								<div>
									<dt className="text-muted-foreground text-xs">
										What staff copy into the item
									</dt>
									<dd className="break-all">{fn}</dd>
								</div>
							) : null}
						</dl>
					</div>
				</aside>
			</div>

			<section aria-label="Submit" className={cn(PANEL, "space-y-4")}>
				<div className="space-y-1">
					<h2 className={HEADING}>Submit to the workshop</h2>
					<p className="max-w-prose text-muted-foreground text-sm">
						Players vote on submissions and staff add the accepted ones to the
						game by hand. Nothing here costs credits, gems or items.
					</p>
				</div>
				<SubmitStep kind={kind} problem={problem} sound={sound} state={state} />
			</section>
		</div>
	);
}
