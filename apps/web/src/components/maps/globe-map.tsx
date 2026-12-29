"use client";

/**
 * The site's world map: a MapLibre globe with no outside services. The
 * country shapes are our own file (`public/maps/countries-110m.json`, from
 * Natural Earth, public domain), so there is no tile server, no key and no
 * request to anyone else. MapLibre loads only when a map is on the page.
 *
 * What it can show:
 *  - `countries`: a number per ISO code, shaded in Titan blue (players).
 *  - `pins`: places (game servers), sized and toned by the caller. With
 *    `onPinSelect` they are real buttons, so keyboard and screen readers
 *    reach them, and the globe turns to the one picked.
 * The globe turns slowly until someone touches it or picks a pin; it never
 * turns with reduced motion, off screen, or in a hidden tab. Scrolling the
 * page is not caught by the map (two fingers, or Ctrl and the wheel, zoom it).
 *
 * If the browser cannot draw WebGL, `fallback` shows instead.
 */
import { countLabel as countWords } from "@/lib/format";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globe-map.css";

import { cn } from "@hype/ui/lib/utils";
import type {
	MapLayerMouseEvent,
	Map as MapLibreMap,
	MapOptions,
	Marker,
} from "maplibre-gl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { useIsSample } from "@/components/site/skullet";
import { prefersReducedMotion } from "@/lib/a11y";
import { type GlobePalette, globePalette, shade } from "./globe-palette";

export const COUNTRIES_URL = "/maps/countries-110m.json";

export interface GlobePin {
	id: string;
	/** Accessible name and tooltip, for example "Singapore, 4 servers, 38 ms". */
	label: string;
	lat: number;
	lng: number;
	/** Short text beside the pin ("38 ms", "4"); none for a bare dot. */
	note?: string;
	/** 0 to 1: how big the pin is (players, servers). */
	size?: number;
	/** live: players on it (it beats); idle: up but empty; down: offline. */
	tone?: "live" | "idle" | "down";
}

type Style = Exclude<MapOptions["style"], string | undefined>;

/** Degrees per second of the idle spin: one slow turn in 3 minutes. */
const SPIN_DEG_PER_SECOND = 2;

/** Width kept for the tooltip, so it never leaves the box. */
const TIP_WIDTH = 180;

const COUNTRY = (id: string | number) => ({ id, source: "countries" });

function layersFor(p: GlobePalette) {
	const t = ["coalesce", ["feature-state", "t"], 0];
	return {
		borders: { "line-color": p.border, "line-width": 0.6 },
		hover: {
			"line-color": p.hover,
			"line-width": [
				"case",
				["boolean", ["feature-state", "hover"], false],
				1.6,
				0,
			],
		},
		land: {
			"fill-color": [
				"case",
				[">", t, 0],
				["interpolate", ["linear"], t, 0, p.low, 1, p.high],
				p.land,
			],
		},
		sea: { "background-color": p.sea },
	};
}

function styleFor(p: GlobePalette): Style {
	const paint = layersFor(p);
	return {
		layers: [
			{ id: "sea", paint: paint.sea, type: "background" },
			{ id: "land", paint: paint.land, source: "countries", type: "fill" },
			{
				id: "borders",
				paint: paint.borders,
				source: "countries",
				type: "line",
			},
			{ id: "hover", paint: paint.hover, source: "countries", type: "line" },
		],
		projection: { type: "globe" },
		sources: {
			countries: {
				// Absolute: MapLibre fetches it from a worker, whose base is blob:.
				data: new URL(COUNTRIES_URL, window.location.origin).href,
				promoteId: "iso",
				type: "geojson",
			},
		},
		version: 8,
	} as Style;
}

type PaintKey = Parameters<MapLibreMap["setPaintProperty"]>[1];

/** Light and dark switch while the map is open. */
function repaint(map: MapLibreMap, p: GlobePalette) {
	for (const [layer, props] of Object.entries(layersFor(p))) {
		for (const [key, value] of Object.entries(props)) {
			// The keys are layersFor's own paint properties.
			map.setPaintProperty(layer, key as PaintKey, value);
		}
	}
}

function drawPin(el: HTMLElement, pin: GlobePin, selected: boolean) {
	el.dataset.tone = pin.tone ?? "idle";
	if (selected) {
		el.dataset.selected = "";
	} else {
		delete el.dataset.selected;
	}
	el.style.setProperty("--pin", String(0.4 + 0.6 * (pin.size ?? 0.5)));
	el.setAttribute("aria-label", pin.label);
	el.title = pin.label;
	const dot = document.createElement("span");
	dot.className = "globe-pin-dot";
	const parts: HTMLElement[] = [dot];
	if (pin.note) {
		const note = document.createElement("span");
		note.className = "globe-pin-note";
		note.textContent = pin.note;
		parts.push(note);
	}
	el.replaceChildren(...parts);
}

/** Removes the markers whose pin is gone. */
function dropMissing(
	markers: Map<string, { el: HTMLElement; marker: Marker }>,
	pins: readonly GlobePin[]
) {
	const keep = new Set(pins.map((p) => p.id));
	for (const [id, { marker }] of markers) {
		if (!keep.has(id)) {
			marker.remove();
			markers.delete(id);
		}
	}
}

/** A pin's button; without `select` it is a plain mark nobody tabs to. */
function pinButton(select: (() => void) | null): HTMLButtonElement {
	const el = document.createElement("button");
	el.type = "button";
	el.className = "globe-pin";
	if (select) {
		el.addEventListener("click", (e) => {
			e.stopPropagation();
			select();
		});
	} else {
		el.tabIndex = -1;
		el.dataset.static = "";
	}
	return el;
}

interface Tip {
	count: number | null;
	name: string;
	x: number;
	y: number;
}

const stillMotion = () => prefersReducedMotion();

export function GlobeMap({
	label,
	countries,
	countLabel = (n) => countWords(n, "player"),
	pins = [],
	selectedPin = null,
	onPinSelect,
	center = [12, 22],
	spin = true,
	fallback = null,
	className,
}: {
	/** Name of the map for screen readers. */
	label: string;
	/** A number per ISO 3166 alpha-2 code (upper case). */
	countries?: Readonly<Record<string, number>>;
	/** How a country's number reads in its tooltip. */
	countLabel?: (n: number) => string;
	pins?: readonly GlobePin[];
	selectedPin?: string | null;
	/** Pins are buttons only when this is set; the globe turns to the pin. */
	onPinSelect?: (id: string) => void;
	/** Where the globe faces first, [lng, lat]. */
	center?: [number, number];
	spin?: boolean;
	/** Shown when the browser cannot draw the map (no WebGL). */
	fallback?: ReactNode;
	className?: string;
}) {
	const box = useRef<HTMLDivElement>(null);
	const mapRef = useRef<MapLibreMap | null>(null);
	const markers = useRef(
		new Map<string, { el: HTMLElement; marker: Marker }>()
	);
	/** Someone moved the globe or picked a pin: it stops turning for good. */
	const touched = useRef(false);
	const [ready, setReady] = useState(false);
	const [failed, setFailed] = useState(false);
	const [tip, setTip] = useState<Tip | null>(null);
	/** Drawn as a loading screen's layout: only the box, no MapLibre. */
	const sample = useIsSample();
	// The latest props, for the map's own event handlers.
	const latest = useRef({ countLabel, countries, onPinSelect });
	useEffect(() => {
		latest.current = { countLabel, countries, onPinSelect };
	});

	// Create the map once; later prop changes go through the effects below.
	// biome-ignore lint/correctness/useExhaustiveDependencies: made once on mount
	useEffect(() => {
		const container = box.current;
		if (!container || sample) {
			return;
		}
		let cancelled = false;
		let map: MapLibreMap | null = null;
		let visible = true;
		let hovered: string | number | null = null;
		const turn = () => {
			if (
				!map ||
				touched.current ||
				!spin ||
				stillMotion() ||
				!visible ||
				document.hidden
			) {
				return;
			}
			const c = map.getCenter();
			c.lng -= SPIN_DEG_PER_SECOND;
			map.easeTo({ center: c, duration: 1000, easing: (n) => n });
		};
		const stop = () => {
			touched.current = true;
			map?.stop();
		};
		const unhover = () => {
			if (map && hovered !== null) {
				map.setFeatureState(COUNTRY(hovered), { hover: false });
			}
			hovered = null;
		};
		const seen = new IntersectionObserver((entries) => {
			visible = Boolean(entries.at(-1)?.isIntersecting);
			turn();
		});
		const onVisibility = () => turn();
		const theme = new MutationObserver(() => {
			if (map?.isStyleLoaded()) {
				repaint(map, globePalette());
			}
		});

		import("maplibre-gl")
			.then(({ Map: MapClass, setWorkerUrl }) => {
				if (cancelled) {
					return;
				}
				// MapLibre looks for its worker next to its own file, which the
				// bundler moved: point it at the worker the bundler emitted.
				setWorkerUrl(
					new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url)
						.href
				);
				map = new MapClass({
					attributionControl: false,
					center,
					container,
					cooperativeGestures: true,
					dragRotate: false,
					fadeDuration: 0,
					maxZoom: 5,
					minZoom: 0.6,
					pitchWithRotate: false,
					renderWorldCopies: false,
					style: styleFor(globePalette()),
					zoom: 1.35,
				});
				mapRef.current = map;
				map.touchZoomRotate.disableRotation();
				map.on("load", () => {
					setReady(true);
					turn();
				});
				map.on("moveend", turn);
				map.on("mousedown", stop);
				map.on("touchstart", stop);
				map.on("wheel", stop);
				map.on("mousemove", "land", (e: MapLayerMouseEvent) => {
					const f = e.features?.[0];
					const id = f?.id;
					if (!map || id === undefined) {
						return;
					}
					if (hovered !== id) {
						unhover();
						hovered = id;
						map.setFeatureState(COUNTRY(id), { hover: true });
					}
					const width = container.clientWidth;
					setTip({
						count: latest.current.countries?.[String(id)] ?? null,
						name: String(f?.properties?.name ?? id),
						x: Math.min(e.point.x + 12, Math.max(0, width - TIP_WIDTH)),
						y: e.point.y + 12,
					});
				});
				map.on("mouseleave", "land", () => {
					unhover();
					setTip(null);
				});
				seen.observe(container);
				document.addEventListener("visibilitychange", onVisibility);
				theme.observe(document.documentElement, {
					attributeFilter: ["class"],
					attributes: true,
				});
			})
			.catch(() => {
				// No WebGL, or MapLibre failed to load.
				if (!cancelled) {
					setFailed(true);
				}
			});

		return () => {
			cancelled = true;
			seen.disconnect();
			theme.disconnect();
			document.removeEventListener("visibilitychange", onVisibility);
			for (const { marker } of markers.current.values()) {
				marker.remove();
			}
			markers.current.clear();
			map?.remove();
			mapRef.current = null;
		};
	}, []);

	// Country numbers -> how deep each country is shaded.
	useEffect(() => {
		const map = mapRef.current;
		if (!(map && ready)) {
			return;
		}
		map.removeFeatureState({ source: "countries" });
		const entries = Object.entries(countries ?? {});
		const max = Math.max(0, ...entries.map(([, n]) => n));
		for (const [iso, n] of entries) {
			const t = shade(n, max);
			if (t > 0) {
				map.setFeatureState(COUNTRY(iso), { t });
			}
		}
	}, [countries, ready]);

	// Pins -> markers: added, redrawn in place, removed.
	useEffect(() => {
		const map = mapRef.current;
		if (!(map && ready)) {
			return;
		}
		let cancelled = false;
		import("maplibre-gl").then(({ Marker: MarkerClass }) => {
			if (cancelled) {
				return;
			}
			dropMissing(markers.current, pins);
			for (const pin of pins) {
				const have = markers.current.get(pin.id);
				if (have) {
					drawPin(have.el, pin, pin.id === selectedPin);
					have.marker.setLngLat([pin.lng, pin.lat]);
					continue;
				}
				const el = pinButton(
					latest.current.onPinSelect
						? () => latest.current.onPinSelect?.(pin.id)
						: null
				);
				drawPin(el, pin, pin.id === selectedPin);
				const marker = new MarkerClass({
					anchor: "center",
					element: el,
					// A pin on the far side of the globe would show through it in the
					// wrong place: hide it until the globe turns it into view.
					opacityWhenCovered: 0,
				})
					.setLngLat([pin.lng, pin.lat])
					.addTo(map);
				markers.current.set(pin.id, { el, marker });
			}
		});
		return () => {
			cancelled = true;
		};
	}, [pins, ready, selectedPin]);

	// Turn to the picked pin.
	useEffect(() => {
		const map = mapRef.current;
		const pin = pins.find((p) => p.id === selectedPin);
		if (!(map && ready && pin)) {
			return;
		}
		touched.current = true;
		map.stop();
		map.easeTo({
			center: [pin.lng, pin.lat],
			duration: stillMotion() ? 0 : 900,
			zoom: Math.max(map.getZoom(), 1.8),
		});
	}, [pins, ready, selectedPin]);

	if (failed) {
		return <>{fallback}</>;
	}
	return (
		<section
			aria-label={label}
			className={cn("relative overflow-hidden", className)}
		>
			{/* MapLibre's own CSS makes its box `position: relative`, which beats
			    a utility class on that box: the inner box fills an outer one. */}
			<div className="absolute inset-0">
				<div className="size-full" ref={box} />
			</div>
			{ready ? null : (
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-0 flex items-center justify-center"
				>
					<span className="aspect-square h-[78%] animate-pulse rounded-full bg-tint-strong motion-reduce:animate-none" />
				</div>
			)}
			{tip ? (
				<div
					className="pointer-events-none absolute z-10 rounded-lg bg-foreground px-2.5 py-1.5 text-background text-xs shadow-lg"
					style={{ left: tip.x, maxWidth: TIP_WIDTH, top: tip.y }}
				>
					<p className="font-semibold">{tip.name}</p>
					<p className="opacity-75">
						{tip.count ? countLabel(tip.count) : "No players yet"}
					</p>
				</div>
			) : null}
		</section>
	);
}
