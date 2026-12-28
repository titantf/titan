/**
 * The share card of a map (#435): its picture, mode, makers, rating, hours
 * played and best record. Pure; load-workshop.ts reads the data.
 */
import { plainPlayerName } from "@hype/contracts/colour-codes";
import type { MapDetail } from "@hype/contracts/maps";

import { recordText } from "@/components/map-db/detail/format";
import { MODE_LABEL } from "@/components/map-db/mode-meta";
import { monthYear } from "@/lib/seo-schema-social";
import {
	joinNames,
	mapImage,
	mapKind,
	sentences,
} from "@/lib/seo-schema-workshop";

import type { DetailCardModel } from "./detail-card";
import { clampText, countOf, formatCount } from "./text";

const DESCRIPTION_MAX = 200;
const HOUR = 3600;
/** The record a card shows when the map has it; else the map's first one. */
const FIRST_RECORD = "fastest-round";

/** The one record of the card, as a title and a value. */
function recordFact(map: MapDetail) {
	const record =
		map.records.find(({ kind }) => kind === FIRST_RECORD) ?? map.records[0];
	if (!(record && record.value > 0)) {
		return [];
	}
	const { title, value } = recordText(record.kind, record.value);
	return [{ label: title, value }];
}

/** What a card says of a map nobody played or rated yet. */
function untriedFacts({ addedAt, rotationServers }: MapDetail) {
	const added = monthYear(addedAt);
	return [
		...(added ? [{ label: "Added", value: added }] : []),
		...(rotationServers > 0
			? [{ label: "In rotation", value: countOf(rotationServers, "server") }]
			: []),
	];
}

/** The card of a map. A map without a picture gets the Titan mark. */
export function mapCard(map: MapDetail): DetailCardModel {
	const kind = mapKind(map, MODE_LABEL[map.mode]);
	const makers = joinNames(
		map.creators.map(({ name }) => plainPlayerName(name)).filter(Boolean)
	);
	const hours = Math.floor(map.allTime.secondsPlayed / HOUR);
	const { average, count } = map.rating;
	const rating = `${average.toFixed(1)} of 5`;
	const facts = [
		...(count > 0 ? [{ label: "Rating", value: rating }] : []),
		...(hours > 0
			? [{ label: "Hours played", value: formatCount(hours) }]
			: []),
		...recordFact(map),
	];
	const file = map.name === map.title ? "" : ` (${map.name})`;
	const known = [
		count > 0 ? `rated ${rating}` : "",
		hours > 0 ? `${countOf(hours, "hour")} played` : "",
	].filter(Boolean);
	return {
		alt: `${map.title}${file}, a Team Fortress 2 map${makers ? ` by ${makers}` : ""}${known.length > 0 ? `, ${known.join(", ")}` : ""}, on titan.tf.`,
		art: { kind: "cover", src: mapImage(map)?.url ?? null },
		facts: facts.length > 0 ? facts : untriedFacts(map),
		kind,
		text:
			clampText(
				sentences(makers ? `By ${makers}.` : null, map.description),
				DESCRIPTION_MAX
			) || null,
		title: map.title,
	};
}
