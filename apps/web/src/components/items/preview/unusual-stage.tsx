"use client";

// An unusual effect or a pose of the Wardrobe as a profile shows it: on the viewer's class, the one they picked on the Play
// page (the Soldier until they picked one), or on the first class that can do
// it, in the wardrobe's lit room. Loaded only when the preview opens; three.js
// comes with it.
import type { WardrobeItem } from "@hype/contracts/wardrobe-catalog";
import { useState } from "react";

import {
	LOOK_STORAGE_KEY,
	lobbyLook,
	parseSavedLooks,
} from "@/components/servers/lobby/lobby-look";
import { classTitle } from "@/components/tf2/classes";
import { useCatalog } from "@/components/tf2/use-catalog";
import { drawnLook, LookImage } from "@/components/wardrobe/look-image";
import { useCatalogItem } from "@/components/wardrobe/use-wardrobe-catalog";
import { WardrobeMerc } from "@/components/wardrobe/wardrobe-merc";
import {
	wardrobeArmed,
	wardrobeClasses,
	wardrobeMerc,
} from "@/components/wardrobe/wardrobe-models";
import { WornStageRoom } from "@/components/worn-look/worn-look-stage";
import { useMe } from "@/hooks/use-me";
import "@/tf2-scene.css";

/** The picks saved on this device; none when storage is blocked. */
function savedLooks() {
	try {
		return parseSavedLooks(window.localStorage.getItem(LOOK_STORAGE_KEY));
	} catch {
		return {};
	}
}

export function UnusualStage({
	item,
}: {
	item: Pick<WardrobeItem, "id" | "image" | "kind" | "name">;
}) {
	const { data: me } = useMe();
	const [saved] = useState(savedLooks);
	const { class: picked, team } = lobbyLook({
		fallback: "soldier",
		live: null,
		saved: saved[me?.user.steamId ?? ""] ?? null,
		team: "red",
	});
	// An effect plays on every class; a taunt or a stance may not.
	const listed = useCatalogItem(item.kind === "unusual" ? null : item.id);
	const classes = wardrobeClasses(listed?.classes);
	const tfClass = classes.includes(picked) ? picked : (classes[0] ?? picked);
	const { catalog } = useCatalog(tfClass, wardrobeArmed(item, tfClass));
	const spec = wardrobeMerc(item, tfClass, team, catalog);
	const label = `${item.name} on the ${classTitle(tfClass)}`;
	const still = drawnLook(item.id, item.image) ? (
		<LookImage id={item.id} image={item.image} live={false} />
	) : (
		// biome-ignore lint/performance/noImgElement: static stills from public/wardrobe
		<img alt="" height={600} src={item.image} width={450} />
	);
	return (
		<figure aria-label={label} className="tf2-skin-stage">
			{spec ? (
				<WornStageRoom
					figure={
						<WardrobeMerc
							label={`${label}, drag to turn`}
							picture={still}
							spec={spec}
						/>
					}
					fill
					team={team}
				/>
			) : (
				<span className="worn-look-fallback">{still}</span>
			)}
		</figure>
	);
}
