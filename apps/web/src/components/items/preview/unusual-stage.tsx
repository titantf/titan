"use client";

// An unusual effect of the Wardrobe as the game draws it: its own particle
// effect on the head of the viewer's class, the one they picked on the Play
// page (the Soldier until they picked one), in the wardrobe's lit room.
// Loaded only when the preview opens; three.js comes with it.
import type { WardrobeItem } from "@hype/contracts/wardrobe-catalog";
import { useState } from "react";

import { LOST_FX_BASE } from "@/components/commerce/plus-lost";
import {
	LOOK_STORAGE_KEY,
	lobbyLook,
	lobbyModels,
	parseSavedLooks,
} from "@/components/servers/lobby/lobby-look";
import { classTitle } from "@/components/tf2/classes";
import { WornStageScene } from "@/components/worn-look/worn-look-stage";
import { useMe } from "@/hooks/use-me";

/** The picks saved on this device; none when storage is blocked. */
function savedLooks() {
	try {
		return parseSavedLooks(window.localStorage.getItem(LOOK_STORAGE_KEY));
	} catch {
		return {};
	}
}

export function UnusualStage({
	effect,
	item,
}: {
	effect: number;
	item: WardrobeItem;
}) {
	const { data: me } = useMe();
	const [saved] = useState(savedLooks);
	const look = lobbyLook({
		fallback: "soldier",
		live: null,
		saved: saved[me?.user.steamId ?? ""] ?? null,
		team: "red",
	});
	const models = lobbyModels(look);
	const label = `${item.name} on the ${classTitle(look.class)}`;
	const still = (
		// biome-ignore lint/performance/noImgElement: static stills from public/wardrobe
		<img alt="" height={600} src={item.image} width={450} />
	);
	return (
		<figure aria-label={label} className="tf2-skin-stage">
			{models ? (
				<WornStageScene
					fallback={still}
					fill
					label={`${label}, drag to turn`}
					models={{ ...models, effect: { base: LOST_FX_BASE, id: effect } }}
					turn="sway"
				/>
			) : (
				<span className="worn-look-fallback">{still}</span>
			)}
		</figure>
	);
}
