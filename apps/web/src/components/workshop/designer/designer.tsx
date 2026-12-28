"use client";

import {
	type DesignerKind,
	type DesignerKindId,
	designerKind,
	isDesignerKindId,
	isLookKind,
} from "@hype/contracts/workshop-designer";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";

import { useMe } from "@/hooks/use-me";

import { DesignPreview } from "./design-preview";
import {
	artColorOf,
	cardNameOf,
	type DesignPatch,
	type DesignState,
	designProblem,
	EDITOR_ID,
	functionPreview,
	INITIAL_DESIGN,
	isSiteKind,
	itemNameOf,
	namesItself,
	previewValues,
	suggestedName,
} from "./designer-state";
import { DesignItemCard, QualityPicker } from "./item-card";
import {
	ChatDyeEditor,
	NameDyeEditor,
	PaintEditor,
	RagdollEditor,
	TextKindEditor,
	TitleEditor,
} from "./kind-editors";
import { KindPicker } from "./kind-picker";
import type { SoundHandle } from "./sound-editor";
import { TagEditor } from "./tag-editor";
import { useDesignDraft } from "./use-design-draft";
import { WriteForMe } from "./write-for-me";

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

// The editors of a nameplate, a frame and a name style (#1630) with the list
// of fonts, and a member's own designs: only for those kinds.
const PieceEditor = dynamic(
	() => import("./piece-editor").then((m) => m.PieceEditor),
	{ loading: () => <Skeleton className="h-96" />, ssr: false }
);
// The studio that makes the picture of a trail, an emote and a badge.
const PictureEditor = dynamic(
	() => import("./picture-editor").then((m) => m.PictureEditor),
	{ loading: () => <Skeleton className="h-96" />, ssr: false }
);
const MyPieces = dynamic(() => import("./my-pieces").then((m) => m.MyPieces), {
	loading: () => <Skeleton className="h-24" />,
	ssr: false,
});

const HEADING = "font-display font-extrabold text-lg uppercase leading-tight";
const PANEL = "rounded-xl bg-card p-4 sm:p-5";

/** What stands over the preview: where the item shows. */
function previewHeading(kind: DesignerKind): string {
	if (isSiteKind(kind)) {
		return "On the website";
	}
	return kind.needs === "sound" ? "Your item" : "As the game shows it";
}

function Editor({
	kind,
	state,
	update,
}: {
	kind: DesignerKind;
	state: DesignState;
	update: (patch: DesignPatch) => void;
}): ReactNode {
	switch (kind.needs) {
		case "tag":
			return <TagEditor state={state} update={update} />;
		case "text":
			return <TextKindEditor kind={kind} state={state} update={update} />;
		case "title":
			return <TitleEditor kind={kind} state={state} update={update} />;
		case "paint":
			return <PaintEditor kind={kind} state={state} update={update} />;
		case "ragdoll":
			return <RagdollEditor kind={kind} state={state} update={update} />;
		case "team-colors":
			return <NameDyeEditor kind={kind} state={state} update={update} />;
		case "color":
			return <ChatDyeEditor kind={kind} state={state} update={update} />;
		case "picture":
			// Each kind starts with its own file and settings.
			return (
				<PictureEditor
					key={kind.id}
					kind={kind}
					state={state}
					update={update}
				/>
			);
		case "piece":
			return <PieceEditor kind={kind} state={state} update={update} />;
		default:
			return null;
	}
}

/**
 * The Item Designer: pick a kind, make it, see (or hear) it as the game
 * will show it, download it, submit it. The kind is in the address
 * (`?kind=title`), so a link opens the right designer and Back keeps it.
 */
export function ItemDesigner({
	initialKind = INITIAL_DESIGN.kindId,
}: {
	initialKind?: DesignerKindId;
}) {
	const nameId = useId();
	const [state, setState] = useState<DesignState>(() => ({
		...INITIAL_DESIGN,
		kindId: initialKind,
	}));
	const [hasSound, setHasSound] = useState(false);
	const [description, setDescription] = useState("");
	const sound = useRef<SoundHandle | null>(null);
	const { data: me } = useMe();
	const update = useCallback(
		(patch: DesignPatch) =>
			setState((previous) => ({
				...previous,
				...(typeof patch === "function" ? patch(previous) : patch),
			})),
		[]
	);
	// The address decides: a link, Back and Forward open their own kind.
	const asked = useSearchParams().get("kind");
	useEffect(() => {
		if (isDesignerKindId(asked)) {
			update({ kindId: asked });
		}
	}, [asked, update]);
	const clearDraft = useDesignDraft(
		{ description, design: state },
		asked,
		(kept) => {
			setDescription(kept.description);
			setState(kept.design);
		}
	);
	const pickKind = (kindId: DesignerKindId) => {
		update({ kindId });
		window.history.replaceState(null, "", `?kind=${kindId}`);
	};
	const kind = designerKind(state.kindId);
	const isSound = kind.needs === "sound";
	const isLook = isLookKind(kind);
	const playerName = me?.user.name || "Player";
	const itemName = itemNameOf(state, kind);
	const problem = designProblem(state, kind, hasSound);
	const fn = functionPreview(state, kind);
	const values = previewValues(state, kind);

	const card = (
		<DesignItemCard
			artColor={artColorOf(kind, values)}
			kind={kind}
			look={values.look}
			name={cardNameOf(state, kind)}
			picture={values.picture}
			quality={state.quality}
			text={values.tagText}
		/>
	);

	return (
		<div className="space-y-6">
			<section aria-label="What to make" className={cn(PANEL, "space-y-4")}>
				<KindPicker current={state.kindId} onPick={pickKind} />
				<p className="text-sm">
					<span className="font-semibold">{kind.label}.</span> {kind.blurb}
					{kind.maxSeconds
						? ` At most ${kind.maxSeconds} seconds. ${kind.limitReason ?? ""}`
						: ""}
				</p>
			</section>

			<div
				className={cn(
					"grid items-start gap-6",
					// A page of the website needs the room; a chat line does not.
					isLook
						? "lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]"
						: "lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]"
				)}
			>
				<section
					aria-label={`Make your ${kind.label}`}
					className={cn(
						PANEL,
						"space-y-6 outline-none focus-visible:ring-3 focus-visible:ring-ring"
					)}
					id={EDITOR_ID}
					tabIndex={-1}
				>
					<WriteForMe
						description={description}
						kind={kind}
						onDescription={setDescription}
						state={state}
						update={update}
					>
						<h2 className={HEADING}>Make it</h2>
					</WriteForMe>
					{namesItself(kind) ? null : (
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
							{kind.picture?.folder ? (
								<p className="text-muted-foreground text-xs">
									Its files in the game are named after it.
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
					<h2 className={HEADING}>{previewHeading(kind)}</h2>
					<DesignPreview kind={kind} playerName={playerName} values={values} />
					<div className="flex flex-wrap items-start gap-4">
						{card}
						<dl className="min-w-40 flex-1 space-y-2 text-sm">
							<div>
								<dt className="text-muted-foreground text-xs">
									{isSiteKind(kind) ? "Where it shows" : "In the game"}
								</dt>
								<dd>{kind.game}</dd>
							</div>
							{fn ? (
								<div>
									<dt className="text-muted-foreground text-xs">
										The value it is stored with
									</dt>
									<dd className="break-all">{fn}</dd>
								</div>
							) : null}
						</dl>
					</div>
				</aside>
			</div>

			{isLook ? (
				<section
					aria-label="Wear it yourself"
					className={cn(PANEL, "space-y-4")}
				>
					<h2 className={HEADING}>Wear it yourself</h2>
					<MyPieces
						kind={kind}
						onKind={pickKind}
						state={state}
						update={update}
					/>
				</section>
			) : null}

			<section aria-label="Submit" className={cn(PANEL, "space-y-4")}>
				<div className="space-y-1">
					<h2 className={HEADING}>Submit to the workshop</h2>
					<p className="max-w-prose text-muted-foreground text-sm">
						Players vote on submissions, and staff accept the best. An accepted
						design becomes a real item exactly as you made it. Nothing here
						costs credits, gems or items.
					</p>
				</div>
				<SubmitStep
					description={description}
					hasSound={hasSound}
					kind={kind}
					onDescription={setDescription}
					onSubmitted={clearDraft}
					problem={problem}
					sound={sound}
					state={state}
				/>
			</section>
		</div>
	);
}
