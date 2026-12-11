// Sample for the dev page (/gallery-preview): real names, sizes and dates of
// a part of the pictures from the old mini-sites (160 of weare.titan.tf, all
// of history.titan.tf), with the real totals per year, made once from Infra's
// copy of those sites; the picture files themselves are not in the repo.
import sample from "./sample-gallery.json";
import type { GalleryImage, GallerySet, GallerySetId } from "./types";

interface SampleRow {
	c: string;
	h: number;
	id: string;
	n: string;
	t: string;
	w: number;
}

interface SampleSet {
	from: string;
	images: SampleRow[];
	to: string;
	total: number;
	years: Record<string, number>;
}

const toImage = (row: SampleRow): GalleryImage => ({
	color: row.c,
	date: row.t,
	height: row.h,
	id: row.id,
	name: row.n,
	width: row.w,
});

export function sampleSet(id: GallerySetId, empty = false): GallerySet {
	const data: SampleSet = sample[id];
	return {
		from: data.from,
		id,
		images: empty ? [] : data.images.map(toImage),
		to: data.to,
		total: empty ? 0 : data.total,
		years: empty ? {} : data.years,
	};
}
