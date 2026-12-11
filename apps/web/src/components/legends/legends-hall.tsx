"use client";

import { useState } from "react";

import {
	allRaised,
	hallStatus,
	LEGENDS,
	raise,
	raiseAll,
	UPDATE_NAME,
} from "./legends-data";
import { LegendGlyphArt, TitanCrest } from "./legends-glyphs";

/**
 * Chapter I: the hall. Seven furled banners, one per old major update. Each
 * one rises when pressed; when all seven fly, the eighth unfurls with the
 * name of this update.
 */
export function LegendsHall() {
	const [raised, setRaised] = useState<ReadonlySet<string>>(() => new Set());
	const home = allRaised(raised);

	return (
		<div className="rotl-hall" data-home={home ? "" : undefined}>
			<ol className="rotl-hall-row">
				{LEGENDS.map((l) => {
					const up = raised.has(l.id);
					return (
						<li key={l.id}>
							<button
								aria-label={
									up
										? `${l.name}, ${l.year}: raised`
										: `Raise the banner of ${l.name}, ${l.year}`
								}
								aria-pressed={up}
								className="rotl-flag"
								data-team={l.team}
								onClick={() => setRaised((r) => raise(r, l.id))}
								type="button"
							>
								<span className="rotl-flag-pole" />
								<span className="rotl-flag-cloth">
									<svg
										aria-hidden="true"
										className="rotl-flag-glyph"
										viewBox="0 0 40 40"
									>
										<LegendGlyphArt glyph={l.glyph} />
									</svg>
								</span>
								<span className="rotl-flag-name">{l.name}</span>
								<span className="rotl-flag-year">{l.year}</span>
							</button>
						</li>
					);
				})}
			</ol>

			<div className="rotl-hall-crown">
				<div aria-hidden="true" className="rotl-crown-banner">
					<svg aria-hidden="true" viewBox="-60 -60 120 120">
						<TitanCrest />
					</svg>
				</div>
				<p aria-live="polite" className="rotl-hall-status" role="status">
					{hallStatus(raised)}
				</p>
				{home ? (
					<p className="rotl-hall-final">
						<span className="rotl-hard">{UPDATE_NAME}</span>
						<span>2026</span>
					</p>
				) : (
					<button
						className="rotl-link-button"
						onClick={() => setRaised(raiseAll())}
						type="button"
					>
						Raise them all
					</button>
				)}
			</div>
		</div>
	);
}
