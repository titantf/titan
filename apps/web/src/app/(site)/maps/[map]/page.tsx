import { MAP_NAME_RE } from "@hype/contracts/maps-limits";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { loadMap } from "@/components/map-db/detail/load-map";
import { MapPage } from "@/components/map-db/detail/map-page";

type Params = Promise<{ map: string }>;

/** The page's map, or null for a name that is not one or a map nobody knows. */
async function loadFromParams(params: Params) {
	let map: string;
	try {
		map = decodeURIComponent((await params).map);
	} catch {
		return null;
	}
	return MAP_NAME_RE.test(map) ? await loadMap(map) : null;
}

export async function generateMetadata({
	params,
}: {
	params: Params;
}): Promise<Metadata> {
	const loaded = await loadFromParams(params);
	if (!loaded) {
		return { title: "Map not found" };
	}
	const { detail } = loaded;
	return {
		description: `${detail.title} (${detail.name}): pictures, player rating, hours played and who is playing it now.`,
		title: detail.title,
	};
}

export default async function MapRoute({ params }: { params: Params }) {
	const loaded = await loadFromParams(params);
	if (!loaded) {
		notFound();
	}
	return <MapPage detail={loaded.detail} servers={loaded.servers} />;
}
