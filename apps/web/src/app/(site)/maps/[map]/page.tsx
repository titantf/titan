import { MAP_NAME_RE } from "@hype/contracts/maps-limits";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { loadMap } from "@/components/map-db/detail/load-map";
import { MapPage } from "@/components/map-db/detail/map-page";
import { MODE_LABEL } from "@/components/map-db/mode-meta";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { ownDeathrun } from "@/components/stats/load-deathrun";
import { readInterested } from "@/lib/read-interested";
import { describe, pageMetadata } from "@/lib/seo";
import {
	isThinMap,
	mapDescription,
	mapNode,
	mapTitle,
} from "@/lib/seo-schema-workshop";

type Params = Promise<{ map: string }>;

/**
 * The page's map (loadMap is cached per request: metadata and page share one
 * read); a name that cannot be a map or a map the API does not know is a 404.
 */
async function loadFromParams(params: Params) {
	let map: string;
	try {
		map = decodeURIComponent((await params).map);
	} catch {
		notFound();
	}
	const loaded = MAP_NAME_RE.test(map) ? await loadMap(map) : null;
	if (!loaded) {
		notFound();
	}
	return loaded;
}

const mapPath = (name: string) => `/maps/${encodeURIComponent(name)}`;

export async function generateMetadata({
	params,
}: {
	params: Params;
}): Promise<Metadata> {
	const { detail } = await loadFromParams(params);
	const mode = MODE_LABEL[detail.mode];
	return pageMetadata({
		description: describe(mapDescription(detail, mode)),
		// opengraph-image.tsx draws it.
		image: null,
		// Never played, never rated and no write-up: nothing a search needs.
		noindex: isThinMap(detail),
		path: mapPath(detail.name),
		title: mapTitle(detail, mode),
	});
}

export default async function MapRoute({ params }: { params: Params }) {
	const { deathrun, detail, rotating, servers } = await loadFromParams(params);
	const [want, viewer] = await Promise.all([
		readInterested({ kind: "map", map: detail.name }),
		deathrun ? ownDeathrun({ map: detail.name.toLowerCase() }) : null,
	]);
	return (
		<>
			<JsonLd
				data={[
					mapNode(detail, MODE_LABEL[detail.mode]),
					breadcrumbList([
						{ name: "Maps", path: "/maps" },
						{ name: detail.title, path: mapPath(detail.name) },
					]),
				]}
			/>
			<MapPage
				deathrun={deathrun}
				detail={detail}
				me={viewer?.me}
				own={viewer?.own}
				rotating={rotating}
				servers={servers}
				want={want}
			/>
		</>
	);
}
