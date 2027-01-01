"use client";

import { type FlairLoadout, wearFlair } from "@hype/contracts/flair-catalog";
import type {
	ThemeDesign,
	ThemeDesignPlace,
	ThemeDesigns,
} from "@hype/contracts/theme-designs";
import type { ThemeLook } from "@hype/contracts/theme-look";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { DESIGNS_KEY } from "@/components/flair/flair-key";
import { useMyFlair } from "@/components/flair/use-my-flair";
import { useMe } from "@/hooks/use-me";
import { errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { freeName, lookOf, sameLook, startOf } from "./design-model";
import {
	canRetry,
	changeList,
	designsApi,
	PLACE_KIND,
	PLACE_WORN,
	themeAsLook,
	useSpreadLook,
	withDesign,
} from "./designs-api";
import { DraftKeeper, type DraftState } from "./draft-keeper";
import {
	type LocalDraft,
	readLocalDraft,
	writeLocalDraft,
} from "./local-draft";
import { type HistoryWay, LookHistory } from "./look-history";
import { droppedLine } from "./look-parts";
import {
	lastUsed,
	PUT_ON,
	placesOf,
	TAKEN_OFF,
	withoutDesign,
} from "./worn-places";

/** The design on the page, with the changes made so far. */
export interface Working {
	/** Null until the server knows it. */
	id: string | null;
	look: ThemeLook;
	name: string;
	/** The last saved look, null before the first save. */
	saved: ThemeLook | null;
}

/** A look, or what makes the next one from the look on the page. */
type LookChange = ThemeLook | ((old: ThemeLook) => ThemeLook);

const NOTHING_WORN: FlairLoadout = {};
const NO_STEPS = { redo: false, undo: false };
const NO_ITEMS: ReadonlySet<string> = new Set();

export const workingOf = (design: ThemeDesign): Working | null => {
	const look = lookOf(design);
	return look && { id: design.id, look, name: design.name, saved: design.look };
};

/** A look for a new design: what the member wears now. */
async function startLook(equipped: FlairLoadout): Promise<ThemeLook> {
	const start = startOf(equipped);
	if ("look" in start) {
		return start.look;
	}
	const { pieces, theme } = start;
	return { ...(await themeAsLook(theme, NO_ITEMS)), pieces };
}

/** The draft left on this device, as the design it belongs to. */
function resumed(
	local: LocalDraft | null,
	list: ThemeDesigns | undefined
): Working | null {
	if (!local) {
		return null;
	}
	const known = list?.designs.find(({ id }) => id === local.id);
	if (list?.plus && !known && list.designs.length >= list.limit) {
		return null;
	}
	return {
		id: known?.id ?? null,
		look: local.look,
		name: local.name,
		saved: known?.look ?? null,
	};
}

/**
 * Everything the designer page does with the member's designs: the one being
 * worked on, its draft on the server (or on the device without Titan+), and
 * saving, wearing, renaming, copying and deleting.
 */
export function useDesigner() {
	const me = useMe();
	const client = useQueryClient();
	const { mine } = useMyFlair(Boolean(me.data));
	const steamId = me.data?.profile?.steamId;
	const owner = me.data?.user.id ?? null;
	const spread = useSpreadLook(steamId);
	const query = useQuery({
		enabled: Boolean(me.data),
		queryFn: designsApi.list,
		queryKey: DESIGNS_KEY,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const list = me.data ? query.data : undefined;
	const plus = list?.plus === true;
	const equipped = (me.data && mine.data?.equipped) || NOTHING_WORN;
	const owned = me.data && mine.data ? new Set(mine.data.owned) : NO_ITEMS;

	const [working, setWorking] = useState<Working | null>(null);
	const [state, setState] = useState<DraftState | null>(null);
	const [busy, setBusy] = useState<"save" | "wear" | null>(null);
	/** The newest design, for answers and drags that come before the next render. */
	const now = useRef<Working | null>(null);
	const keeper = useRef<DraftKeeper<ThemeDesign> | null>(null);
	const saving = useRef<boolean>(false);
	const history = useRef(new LookHistory());
	const [ways, setWays] = useState(NO_STEPS);
	const opened = useRef(false);
	/** Grows with every design put on the page. */
	const turn = useRef(0);

	const show = (next: Working | null) => {
		now.current = next;
		setWorking(next);
	};

	/** Notes the look that a change replaces, for undo. */
	const note = (before: ThemeLook) => {
		history.current.changed(before, Date.now());
		setWays(history.current.ways);
	};

	/** Puts a design on the page; what it replaces is sent first. */
	const open = (next: Working) => {
		keeper.current?.close();
		turn.current += 1;
		const mineNow = () => keeper.current === fresh;
		const fresh = plus
			? new DraftKeeper<ThemeDesign>(next.id, {
					create: designsApi.create,
					keep: designsApi.keep,
					onKept: (design) => {
						changeList(client, (old) => withDesign(old, design));
						// A new design has its id from its first request on.
						if (mineNow() && now.current?.id === null) {
							show({ ...now.current, id: design.id });
						}
					},
					onRefused: (error) => toast.error(errorMessage(error)),
					onState: (answer) => {
						if (mineNow()) {
							setState(answer);
						}
					},
					retry: canRetry,
				})
			: null;
		keeper.current = fresh;
		history.current = new LookHistory();
		setWays(NO_STEPS);
		setState(null);
		show(next);
	};

	const keep = (next: Working) => {
		if (plus) {
			if (!saving.current) {
				keeper.current?.change({ look: next.look, name: next.name });
			}
			return;
		}
		const { id, look, name } = next;
		setState(writeLocalDraft(owner, { id, look, name }) ? "kept" : "refused");
	};

	const change = (part: Partial<Pick<Working, "look" | "name">>) => {
		if (now.current) {
			if (part.look && part.look !== now.current.look) {
				note(now.current.look);
			}
			const next = { ...now.current, ...part };
			show(next);
			keep(next);
		}
	};
	const setLook = (look: LookChange) => {
		if (now.current) {
			change({
				look: typeof look === "function" ? look(now.current.look) : look,
			});
		}
	};

	/** One step back or on. */
	const go = (way: HistoryWay) => {
		const at = now.current;
		const look = at && history.current.go(way, at.look);
		if (look) {
			const next = { ...at, look };
			setWays(history.current.ways);
			show(next);
			keep(next);
		}
	};

	/**
	 * Sets the look of the design on the page now, and of no later one. It is
	 * one step to undo, also right after a slider or another whole look.
	 */
	const hold = () => {
		const at = turn.current;
		return (look: LookChange) => {
			if (turn.current === at) {
				history.current.endStep();
				setLook(look);
				history.current.endStep();
			}
		};
	};

	const names = (list?.designs ?? []).map(({ name }) => name);
	/** A new design, kept from its first change on. */
	const start = (look: ThemeLook, name?: string, keepNow = false) => {
		const next: Working = {
			id: null,
			look,
			name: freeName(names, name),
			saved: null,
		};
		open(next);
		if (keepNow) {
			keep(next);
		}
	};
	const startNew = async () => start(await startLook(equipped));
	const startFrom = async (theme: string, name: string) =>
		start(await themeAsLook(theme, owned), name, true);
	const copy = (design: Pick<Working, "look" | "name">) =>
		start(design.look, design.name, true);

	const ready =
		!me.isPending && (!me.data || (query.isSuccess && !mine.isPending));
	// Opens the first design once, when the answers are in. The functions above
	// change with every render and none of them may open a second one.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once, on `ready`
	useEffect(() => {
		if (!ready || opened.current) {
			return;
		}
		opened.current = true;
		const local = resumed(readLocalDraft(owner), list);
		if (local) {
			open(local);
			if (plus) {
				writeLocalDraft(owner, null);
				keep(local);
			}
			return;
		}
		const last = list && lastUsed(list);
		const kept = last && workingOf(last);
		if (kept) {
			open(kept);
		} else {
			startNew();
		}
	}, [ready]);

	useEffect(() => {
		const leave = () => keeper.current?.close();
		window.addEventListener("pagehide", leave);
		return () => {
			window.removeEventListener("pagehide", leave);
			leave();
		};
	}, []);

	/** Sends one save, and puts the design on in `place`. */
	const send = async (at: Working, place?: ThemeDesignPlace) => {
		const body = { look: at.look, name: at.name };
		const known = (await keeper.current?.settle()) ?? at.id;
		const make = () => keeper.current?.make(body) ?? designsApi.create(body);
		const id = known ?? (await make()).id;
		keeper.current?.named(id);
		const { design, dropped } = await designsApi.save(id, body);
		const look = design.look ?? at.look;
		changeList(client, (old) => withDesign(old, design));
		// Changes made while it was being saved stay on the page.
		const newest = now.current ?? at;
		show({
			...newest,
			id,
			look: newest.look === at.look ? look : newest.look,
			saved: look,
		});
		if (place) {
			const answer = await designsApi.wear(id, [place]);
			changeList(client, (old) => ({ ...old, [PLACE_WORN[place]]: id }));
			spread(answer.equipped);
		} else if (placesOf(list, id).length > 0) {
			const own = { id, look };
			spread({
				...equipped,
				own: list?.worn === id ? own : equipped.own,
				siteOwn: list?.wornSite === id ? own : equipped.siteOwn,
			});
		}
		toast.success(place ? PUT_ON[place] : "Your theme is saved.", {
			description: droppedLine(dropped),
		});
	};
	const saveIn = async (place?: ThemeDesignPlace) => {
		const at = now.current;
		if (!at || saving.current) {
			return;
		}
		saving.current = true;
		setBusy(place ? "wear" : "save");
		let done = false;
		try {
			await send(at, place);
			done = true;
			setState("kept");
		} catch (error) {
			toast.error(errorMessage(error));
		}
		saving.current = false;
		setBusy(null);
		const after = now.current;
		if (after && !(done && after.saved && sameLook(after.look, after.saved))) {
			keep(after);
		}
	};

	/** The normal look again in `place`. */
	const takeOff = async (place: ThemeDesignPlace) => {
		if (saving.current) {
			return;
		}
		setBusy("wear");
		try {
			const answer = await designsApi.takeOff(place);
			changeList(client, (old) => ({ ...old, [PLACE_WORN[place]]: null }));
			spread(answer.equipped);
			toast.success(TAKEN_OFF[place]);
		} catch (error) {
			toast.error(errorMessage(error));
		}
		setBusy(null);
	};

	/** Back to the saved look. */
	const revert = async () => {
		const at = now.current;
		if (!at?.saved) {
			return;
		}
		if (!(plus && at.id)) {
			change({ look: at.saved });
			return;
		}
		await keeper.current?.settle();
		note(at.look);
		show({ ...at, look: at.saved });
		try {
			const design = await designsApi.revert(at.id);
			changeList(client, (old) => withDesign(old, design));
			setState("kept");
		} catch (error) {
			toast.error(errorMessage(error));
		}
	};

	const rename = async (design: Working, name: string) => {
		const clean = name.trim();
		if (!clean || clean === design.name) {
			return;
		}
		if (design.id === now.current?.id) {
			change({ name: clean });
			return;
		}
		if (design.id) {
			try {
				const kept = await designsApi.keep(design.id, {
					look: design.look,
					name: clean,
				});
				changeList(client, (old) => withDesign(old, kept));
			} catch (error) {
				toast.error(errorMessage(error));
			}
		}
	};

	const openNext = (gone: string | null) => {
		const next = list && lastUsed(withoutDesign(list, gone));
		const kept = next && workingOf(next);
		return kept ? open(kept) : startNew();
	};

	/** Deletes a design for good; the next one takes its place on the page. */
	const remove = async (id: string | null) => {
		// Only the design on the page can be without an id. It may get one while
		// its first request is under way: that is the design to delete.
		const here = id === null || now.current?.id === id;
		const known = here ? await keeper.current?.settle() : id;
		const gone = known ?? now.current?.id ?? id;
		try {
			if (gone) {
				await designsApi.remove(gone);
			}
		} catch (error) {
			toast.error(errorMessage(error));
			return;
		}
		// Its draft on this device would bring it back.
		if (!plus && (here || readLocalDraft(owner)?.id === gone)) {
			writeLocalDraft(owner, null);
		}
		changeList(client, (old) => withoutDesign(old, gone));
		const wornIn = placesOf(list, gone);
		if (wornIn.length > 0) {
			spread(
				wornIn.reduce(
					(left, place) => wearFlair(left, PLACE_KIND[place], null),
					equipped
				)
			);
		}
		if (here) {
			openNext(gone);
		}
	};

	const count = (list?.designs.length ?? 0) + (working?.id === null ? 1 : 0);
	return {
		busy,
		change,
		copy,
		/** The member's saved designs, and whether another one fits. */
		designs: list?.designs ?? [],
		/** Designs are kept, but Titan+ ended: nothing is saved or worn. */
		ended: list !== undefined && !plus && list.designs.length > 0,
		equipped,
		failed: query.isError || mine.isError,
		full: list !== undefined && count >= list.limit,
		go,
		/** For an answer that comes later: its look goes to this design only. */
		hold,
		limit: list?.limit ?? 5,
		me: me.data ?? null,
		open: (design: ThemeDesign) => {
			const next = workingOf(design);
			if (next) {
				open(next);
			}
		},
		owned,
		plus,
		remove,
		rename,
		retry: () => {
			query.refetch();
			mine.refetch();
		},
		revert,
		save: () => saveIn(),
		setLook,
		startFrom,
		startNew,
		state,
		/** Whether there is a step to undo or redo. */
		ways,
		working,
		/** Puts the design on the page on in a place, saved first, or off again. */
		wear: (place: ThemeDesignPlace, on: boolean) =>
			on ? saveIn(place) : takeOff(place),
		worn: list?.worn ?? null,
		wornSite: list?.wornSite ?? null,
	};
}

export type Designer = ReturnType<typeof useDesigner>;
