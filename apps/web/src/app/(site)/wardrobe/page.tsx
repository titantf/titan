import type { Route } from "next";
import { permanentRedirect } from "next/navigation";

/**
 * The Wardrobe lives in the Loadout now, as its Cosmetics part: what you can
 * earn sits next to what you wear. Old links land there.
 */
export default function WardrobePage(): never {
	permanentRedirect("/loadout?tab=cosmetics" as Route);
}
