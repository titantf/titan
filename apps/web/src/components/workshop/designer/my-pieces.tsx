"use client";

import {
	FLAIR_KIND_LABEL,
	findFlairItem,
	wearFlair,
} from "@hype/contracts/flair-catalog";
import type { PieceKind } from "@hype/contracts/flair-piece-id";
import type {
	LookPiece,
	LookPieceBody,
	LookPieceSaved,
	LookPieces,
} from "@hype/contracts/look-pieces";
import type {
	DesignerKind,
	DesignerKindId,
} from "@hype/contracts/workshop-designer";
import { Button } from "@hype/ui/components/button";
import { DropdownMenuItem } from "@hype/ui/components/dropdown-menu";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShirtIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { FlairPicture } from "@/components/flair/flair-preview";
import { useMyFlair } from "@/components/flair/use-my-flair";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { DesignRow } from "@/components/theme-designer/design-row";
import { useSpreadLook } from "@/components/theme-designer/designs-api";
import { useMe } from "@/hooks/use-me";
import { errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import {
	type DesignPatch,
	type DesignState,
	itemNameOf,
	lookId,
	openedPiece,
} from "./designer-state";
import {
	isUnsaved,
	keepPlan,
	openPiece,
	pieceName,
	withSaved,
} from "./my-pieces-model";
import { PIECES_KEY, piecesApi } from "./pieces-api";

interface MyPiecesProps {
	kind: DesignerKind;
	/** Opens the designer of another kind. */
	onKind: (kind: DesignerKindId) => void;
	state: DesignState;
	update: (patch: DesignPatch) => void;
}

/** What waits for a yes. */
interface Ask {
	piece: LookPiece;
	what: "delete" | "open";
}

/** The requests of the saved designs; the whole site hears of a worn one. */
function useSavedPieces(steamId: string) {
	const client = useQueryClient();
	const spread = useSpreadLook(steamId);
	const { equip, mine } = useMyFlair();
	const list = useQuery({ queryFn: piecesApi.list, queryKey: PIECES_KEY });
	/** One request at a time: the buttons wait for it. */
	const work = useMutation({
		mutationFn: (job: () => Promise<unknown>) => job(),
		onError: (error) => toast.error(errorMessage(error)),
	});
	const change = (next: (old: LookPieces) => LookPieces) =>
		client.setQueryData<LookPieces>(PIECES_KEY, (old) => old && next(old));
	const isWorn = (id: string) => list.data?.worn.includes(id) ?? false;
	/** A worn design changed or went: what is worn did too. */
	const spreadPiece = (kind: PieceKind, look: string | null) => {
		const equipped = mine.data?.equipped;
		if (equipped) {
			spread(wearFlair(equipped, kind, look));
		} else {
			client.invalidateQueries();
		}
	};
	return {
		busy: work.isPending || equip.isPending,
		isWorn,
		list,
		remove: async ({ id, kind }: LookPiece) => {
			await piecesApi.remove(id);
			change((old) => ({
				...old,
				pieces: old.pieces.filter((piece) => piece.id !== id),
			}));
			if (isWorn(id)) {
				spreadPiece(kind, null);
			}
		},
		run: (job: () => Promise<unknown>) => work.mutate(job),
		save: async (id: string | null, body: LookPieceBody) => {
			const saved = await (id
				? piecesApi.save(id, body)
				: piecesApi.create(body));
			change((old) => withSaved(old, saved.piece));
			if (id && isWorn(id)) {
				spreadPiece(saved.piece.kind, saved.piece.piece);
			}
			return saved;
		},
		takeOff: (kind: PieceKind) => equip.mutate({ itemId: null, kind }),
		wear: async (id: string) => {
			const { equipped } = await piecesApi.wear(id);
			spread(equipped);
		},
	};
}

/** What a player without Titan+ reads: what it is for, and what is kept. */
function PlusNeeded({ list }: { list: LookPieces }) {
	const kept = list.pieces.length > 0 || list.worn.length > 0;
	return (
		<div className="space-y-3">
			<p className="max-w-prose text-sm">
				Wearing your own design needs Titan+. You can still submit it to the
				workshop below.
			</p>
			{kept ? (
				<p className="max-w-prose text-muted-foreground text-sm">
					Your saved designs are kept. They do not show on the site until you
					have Titan+ again.
				</p>
			) : null}
			<Button
				className="h-11 lg:h-10"
				nativeButton={false}
				render={<Link href="/plus" />}
				variant="plus"
			>
				Get Titan+
			</Button>
		</div>
	);
}

/** The saved designs of all three kinds, with what can be done to each. */
function SavedList({
	list,
	onAsk,
	onOpen,
	openId,
	saved,
	steamId,
	update,
}: {
	list: LookPieces;
	onAsk: (ask: Ask) => void;
	onOpen: (piece: LookPiece) => void;
	openId: string | undefined;
	saved: ReturnType<typeof useSavedPieces>;
	steamId: string;
	update: (patch: DesignPatch) => void;
}) {
	if (list.pieces.length === 0) {
		return null;
	}
	return (
		<div className="space-y-2">
			<h3 className="font-medium text-sm">
				Your saved designs ({list.pieces.length} of {list.limit})
			</h3>
			<ul className="space-y-1">
				{list.pieces.map((piece) => {
					const { id, kind, name } = piece;
					const worn = saved.isWorn(id);
					const wearing = list.plus ? "you wear it" : "waits for Titan+";
					return (
						<DesignRow
							actions={
								list.plus ? (
									<DropdownMenuItem
										onClick={() =>
											worn
												? saved.takeOff(kind)
												: saved.run(() => saved.wear(id))
										}
									>
										<ShirtIcon aria-hidden="true" />
										{worn ? "Take off" : "Wear"}
									</DropdownMenuItem>
								) : null
							}
							current={id === openId}
							disabled={saved.busy}
							key={id}
							name={name}
							onDelete={() => onAsk({ piece, what: "delete" })}
							onOpen={() => onOpen(piece)}
							onRename={(next) =>
								saved.run(async () => {
									await saved.save(id, { name: next, piece: piece.piece });
									if (id === openId) {
										update({ itemName: next });
									}
								})
							}
							readOnly={!list.plus}
							status={
								worn
									? `${FLAIR_KIND_LABEL[kind]}, ${wearing}`
									: FLAIR_KIND_LABEL[kind]
							}
							thumb={
								<span className="w-16 shrink-0">
									<FlairPicture
										item={findFlairItem(piece.piece) ?? undefined}
										kind={kind}
										owner={steamId}
									/>
								</span>
							}
						/>
					);
				})}
			</ul>
		</div>
	);
}

/** The two questions: before a design goes, and before work is lost. */
function AskDialog({
	ask,
	onClose,
	onDelete,
	onOpen,
	open,
}: {
	/** Kept while the dialog closes, so its words stay. */
	ask: Ask | null;
	onClose: () => void;
	onDelete: (piece: LookPiece) => void;
	onOpen: (piece: LookPiece) => void;
	open: boolean;
}) {
	const deletes = ask?.what === "delete";
	return (
		<ConfirmDialog
			confirmLabel={deletes ? "Delete" : "Open it"}
			description={
				deletes
					? "If you wear it, it comes off. This cannot be undone."
					: "The design on the page is not saved. Opening this one replaces it."
			}
			destructive={deletes}
			onConfirm={() => {
				if (ask) {
					(deletes ? onDelete : onOpen)(ask.piece);
				}
				onClose();
			}}
			onOpenChange={(next) => {
				if (!next) {
					onClose();
				}
			}}
			open={open}
			title={
				deletes
					? `Delete ${ask?.piece.name ?? "this design"}?`
					: `Open ${ask?.piece.name ?? "this design"}?`
			}
		/>
	);
}

/** The buttons and the list of a signed-in player. */
function Saved({
	kind,
	onKind,
	pieceKind,
	state,
	steamId,
	update,
}: MyPiecesProps & { pieceKind: PieceKind; steamId: string }) {
	const saved = useSavedPieces(steamId);
	const [ask, setAsk] = useState<Ask | null>(null);
	const [asking, setAsking] = useState(false);
	const list = saved.list.data;
	if (saved.list.isLoadingError) {
		return (
			<div className="space-y-3">
				<p className="text-sm">Your saved designs could not be loaded.</p>
				<Button
					className="h-11 lg:h-10"
					onClick={() => saved.list.refetch()}
					type="button"
					variant="outline"
				>
					Try again
				</Button>
			</div>
		);
	}
	if (!list) {
		return <Skeleton className="h-24" />;
	}

	const open = openPiece(list, state, pieceKind);
	const body: LookPieceBody = {
		name: pieceName(
			itemNameOf(state, kind) || open?.name || `My ${kind.label}`
		),
		piece: lookId(state, pieceKind, false),
	};
	const plan = keepPlan(list, open, body);
	const full = list.pieces.length >= list.limit;

	const askFirst = (next: Ask) => {
		setAsk(next);
		setAsking(true);
	};
	/** The saved design becomes the one on the page. */
	const show = (next: LookPiece) => {
		const patch = openedPiece(state, next);
		if (patch) {
			update(patch);
			onKind(patch.kindId);
		}
	};
	const settle = ({ fixed, piece }: LookPieceSaved) => {
		if (fixed) {
			show(piece);
			toast.success("Saved. Some colours were changed so it can be read.");
			return;
		}
		update((old) => ({
			editing: { ...old.editing, [pieceKind]: piece.id },
		}));
	};
	const keep = async (id: string | null) => {
		const result = await saved.save(id, body);
		settle(result);
		return result;
	};
	const wearNow = () =>
		saved.run(async () => {
			if (plan.step === "full") {
				return;
			}
			const id =
				plan.step === "wear"
					? plan.id
					: (await keep(plan.step === "save" ? plan.id : null)).piece.id;
			await saved.wear(id);
			toast.success("You wear it now.");
		});
	const saveOnly = (id: string | null) =>
		saved.run(async () => {
			const { fixed } = await keep(id);
			if (!fixed) {
				toast.success("Saved.");
			}
		});

	return (
		<div className="space-y-6">
			{list.plus ? (
				<div className="space-y-3">
					<p className="max-w-prose text-muted-foreground text-sm">
						With Titan+ you can wear your design right away and keep up to{" "}
						{list.limit}. It shows on the website, not in the game.
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							busy={saved.busy}
							className="h-11 lg:h-10"
							disabled={plan.step === "full"}
							onClick={wearNow}
							type="button"
						>
							Wear it now
						</Button>
						{plan.step === "wear" ? null : (
							<Button
								busy={saved.busy}
								className="h-11 lg:h-10"
								disabled={plan.step === "full"}
								onClick={() => saveOnly(open?.id ?? null)}
								type="button"
								variant="outline"
							>
								{open ? "Save changes" : "Save"}
							</Button>
						)}
						{open && plan.step === "save" ? (
							<Button
								busy={saved.busy}
								className="h-11 lg:h-10"
								disabled={full}
								onClick={() => saveOnly(null)}
								type="button"
								variant="ghost"
							>
								Save as new
							</Button>
						) : null}
					</div>
					{full ? (
						<p className="text-muted-foreground text-sm">
							You have {list.limit} saved designs, the most you can keep. Delete
							one to save another.
						</p>
					) : null}
				</div>
			) : (
				<PlusNeeded list={list} />
			)}
			<SavedList
				list={list}
				onAsk={askFirst}
				onOpen={(piece) => {
					if (isUnsaved(list, state, piece.kind)) {
						askFirst({ piece, what: "open" });
					} else {
						show(piece);
					}
				}}
				openId={open?.id}
				saved={saved}
				steamId={steamId}
				update={update}
			/>
			<AskDialog
				ask={ask}
				onClose={() => setAsking(false)}
				onDelete={(piece) => saved.run(() => saved.remove(piece))}
				onOpen={show}
				open={asking}
			/>
		</div>
	);
}

/**
 * "Wear it yourself" in the Item Designer (#1630): a Titan+ member puts the
 * design on, and wears, changes and deletes the ones they saved.
 */
export function MyPieces(props: MyPiecesProps) {
	const { data: me } = useMe();
	const { piece } = props.kind;
	if (me === undefined) {
		return <Skeleton className="h-24" />;
	}
	if (!piece) {
		return null;
	}
	if (me === null) {
		return (
			<div className="space-y-3">
				<p className="max-w-prose text-sm">
					Sign in to save your design. Wearing your own needs Titan+.
				</p>
				<SteamSignInButton />
			</div>
		);
	}
	return <Saved {...props} pieceKind={piece} steamId={me.user.steamId ?? ""} />;
}
