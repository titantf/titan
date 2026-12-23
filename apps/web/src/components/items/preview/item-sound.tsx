"use client";

// Play buttons for sound items (Battle Calls, Medic and Death Cries, Taunt
// and Ubercharge Reactions, round end music, Dispenser Themes) wherever the
// site shows one. `ItemSoundChip` is the small round button over a tile's
// picture; `ItemSoundPlayer` is the full player (waveform, length, a voice
// pack's classes) for an item's own page or window. Both play the file the
// game plays (lib/item-sounds.ts); a place that does not know the item's
// file name passes its `itemId`, and the name is read from the catalog
// (only when needed: a tile asks on the first press).
import { cn } from "@hype/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircleIcon, PlayIcon, SquareIcon } from "lucide-react";
import {
	type MouseEvent,
	useEffect,
	useState,
	useSyncExternalStore,
} from "react";

import {
	playerServerSnapshot,
	playerSnapshot,
	playSound,
	primeAudio,
	stopSound,
	subscribePlayer,
} from "@/lib/audio/item-sound-player";
import { isSoundItemType, itemSound, itemSoundUrls } from "@/lib/item-sounds";
import { qualityColor } from "@/lib/items";

import { CATALOG_STALE_MS, catalogItemKey, fetchCatalogItem } from "./catalog";
import { SoundPreview } from "./sound-preview";

/** What a place knows of a sound item. */
export interface SoundItemRef {
	/** The item's function (its sound file name), when the place has it. */
	function?: string | null;
	/** Catalog id: the function is read from the catalog when missing. */
	itemId?: string | null;
	type?: string | null;
}

const needsLookup = (item: SoundItemRef): boolean =>
	!item.function && Boolean(item.itemId) && isSoundItemType(item.type);

/** Which line of each pack a tile plays next: presses go round the lines. */
const nextLine = new Map<string, number>();

function useSoundPlayer() {
	return useSyncExternalStore(
		subscribePlayer,
		playerSnapshot,
		playerServerSnapshot
	);
}

/**
 * A round play and stop button for a sound item's tile. Renders nothing for
 * other items, or when the item's function says the site cannot play it (TF2's
 * own sounds). Place it over the picture, as a sibling of the tile's own link
 * or button (never inside one).
 */
export function ItemSoundChip({
	item,
	name,
	className,
}: {
	item: SoundItemRef;
	/** Item name, for the button's label. */
	name: string;
	className?: string;
}) {
	const queryClient = useQueryClient();
	const player = useSoundPlayer();
	const [urls, setUrls] = useState<string[] | null>(null);
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	const playing =
		player.playing !== null && (urls?.includes(player.playing) ?? false);

	// A tile scrolled away or filtered out stops its sound.
	const urlsKey = urls?.join(" ") ?? "";
	useEffect(
		() => () => {
			const now = playerSnapshot().playing;
			if (now && urlsKey.split(" ").includes(now)) {
				stopSound();
			}
		},
		[urlsKey]
	);

	if (
		!isSoundItemType(item.type) ||
		(item.function && !itemSound(item.type, item.function))
	) {
		return null;
	}

	const resolve = async (): Promise<string[] | null> => {
		if (urls) {
			return urls;
		}
		let fn = item.function ?? null;
		if (!fn && item.itemId) {
			const { itemId } = item;
			const def = await queryClient.fetchQuery({
				queryFn: () => fetchCatalogItem(itemId),
				queryKey: catalogItemKey(itemId),
				staleTime: CATALOG_STALE_MS,
			});
			fn = def.function ?? null;
		}
		const sound = itemSound(item.type, fn);
		const found = sound ? itemSoundUrls(sound) : null;
		setUrls(found);
		return found;
	};

	const toggle = async (event: MouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
		if (playing) {
			stopSound();
			return;
		}
		primeAudio();
		setBusy(true);
		try {
			const list = await resolve();
			if (!list?.length) {
				setFailed(true);
				return;
			}
			const key = list[0] ?? "";
			const index = nextLine.get(key) ?? 0;
			nextLine.set(key, (index + 1) % list.length);
			await playSound(list[index] ?? key);
			setFailed(false);
		} catch {
			setFailed(true);
		} finally {
			setBusy(false);
		}
	};

	let icon = <PlayIcon aria-hidden className="ml-0.5 size-3.5 fill-current" />;
	if (busy) {
		icon = <LoaderCircleIcon aria-hidden className="size-4 animate-spin" />;
	} else if (playing) {
		icon = <SquareIcon aria-hidden className="size-3 fill-current" />;
	}
	let label = playing ? `Stop ${name}` : `Play ${name}`;
	if (failed) {
		label = `${name}: the sound could not be loaded`;
	}

	return (
		<button
			aria-label={label}
			className={cn("item-sound-chip", className)}
			data-failed={failed ? "" : undefined}
			data-playing={playing ? "" : undefined}
			onClick={toggle}
			title={failed ? "The sound could not be loaded" : undefined}
			type="button"
		>
			{icon}
		</button>
	);
}

/**
 * The full sound player for an item's page or window. Renders nothing for
 * items that play no sound.
 */
export function ItemSoundPlayer({
	item,
	name,
	quality,
	accent,
	className,
}: {
	item: SoundItemRef;
	name: string;
	quality?: string | null;
	/** Colour of the played part; the quality colour by default. */
	accent?: string;
	className?: string;
}) {
	const itemId = item.itemId ?? "";
	const { data } = useQuery({
		enabled: needsLookup(item),
		queryFn: () => fetchCatalogItem(itemId),
		queryKey: catalogItemKey(itemId),
		staleTime: CATALOG_STALE_MS,
	});
	const sound = itemSound(
		item.type ?? data?.type,
		item.function ?? data?.function
	);
	if (!sound) {
		return null;
	}
	return (
		<SoundPreview
			accent={accent ?? qualityColor(quality ?? data?.quality ?? null)}
			className={className}
			name={name}
			sound={sound}
		/>
	);
}
