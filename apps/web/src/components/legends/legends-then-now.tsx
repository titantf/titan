"use client";

import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { useState } from "react";
import { OpenSection } from "@/components/core/open-section";

import { BRAND_NEW, REBUILD, THEN_NOW } from "./legends-then-now-data";

const PIC = "/legends/then-now";

/**
 * The old titan.tf next to the new one. Pick a page, then drag the line: the
 * real old page (still up at titan.tf) on the left, the new one on the right.
 * The range input covers the whole picture, so a drag anywhere moves the line
 * and the arrow keys work too.
 */
function Compare() {
	const [pick, setPick] = useState(0);
	const [split, setSplit] = useState(50);
	const pair = THEN_NOW[pick] ?? THEN_NOW[0];
	if (!pair) {
		return null;
	}
	return (
		<div className="rotl-tn-compare">
			<div className="rotl-tn-tabs">
				{THEN_NOW.map((p, i) => (
					<button
						aria-pressed={i === pick}
						className="rotl-tn-tab"
						key={p.id}
						onClick={() => {
							setPick(i);
							setSplit(50);
						}}
						type="button"
					>
						{p.label}
					</button>
				))}
			</div>
			<div
				className="rotl-tn-frame"
				style={{ "--split": `${split}%` } as CSSProperties}
			>
				<Image
					alt={`The ${pair.label.toLowerCase()} on the new titan.tf`}
					className="rotl-tn-pic"
					draggable={false}
					height={1000}
					key={`new-${pair.id}`}
					sizes="(min-width: 1344px) 1280px, 95vw"
					src={`${PIC}/new-${pair.id}.webp`}
					width={1600}
				/>
				<Image
					alt={`The ${pair.label.toLowerCase()} on the old titan.tf`}
					className="rotl-tn-pic rotl-tn-pic--old"
					draggable={false}
					height={1000}
					key={`old-${pair.id}`}
					sizes="(min-width: 1344px) 1280px, 95vw"
					src={`${PIC}/old-${pair.id}.webp`}
					width={1600}
				/>
				<span aria-hidden="true" className="rotl-tn-seam" />
				<span aria-hidden="true" className="rotl-tn-tag rotl-tn-tag--old">
					Titan 2
				</span>
				<span aria-hidden="true" className="rotl-tn-tag rotl-tn-tag--new">
					Titan 3
				</span>
				<input
					aria-label={`${pair.label}: slide from Titan 2 to Titan 3`}
					aria-valuetext={`${split}% Titan 2`}
					className="rotl-tn-range"
					max={100}
					min={0}
					onChange={(e) => setSplit(Number(e.currentTarget.value))}
					type="range"
					value={split}
				/>
			</div>
			<div className="rotl-tn-caption">
				<p>{pair.note}</p>
				<OpenSection href={pair.href}>
					<Link className="rotl-text-link" href={pair.href as Route}>
						Open the new {pair.label.toLowerCase()}
						<ArrowRightIcon aria-hidden="true" className="size-4" />
					</Link>
				</OpenSection>
			</div>
		</div>
	);
}

/** Titan 2 to Titan 3: the walkthrough band between the hall and the chapters. */
export function LegendsThenNow() {
	return (
		<section
			aria-labelledby="rotl-then-now-title"
			className="rotl-tn"
			id="then-now"
		>
			<div className="rotl-tn-head">
				<h2 className="rotl-band-title" id="rotl-then-now-title">
					<span className="rotl-tn-team rotl-tn-team--red">Titan 2</span> next
					to <span className="rotl-tn-team rotl-tn-team--blu">Titan 3</span>
				</h2>
				<p className="rotl-tn-lede">
					The old titan.tf is still up. Pick a page, then drag the line to see
					it next to the new one.
				</p>
			</div>

			<Compare />

			<h3 className="rotl-tn-subtitle">Brand new in Titan 3</h3>
			<ul className="rotl-tn-grid">
				{BRAND_NEW.map((f) => (
					<OpenSection href={f.href} key={f.id}>
						<li>
							<Link className="rotl-tn-card" href={f.href as Route}>
								<Image
									alt=""
									className="rotl-tn-card-pic"
									draggable={false}
									height={600}
									sizes="(min-width: 1024px) 300px, (min-width: 640px) 45vw, 90vw"
									src={`${PIC}/new-${f.id}.webp`}
									width={960}
								/>
								<span className="rotl-tn-tip">
									<span className="rotl-tn-card-name" data-quality={f.quality}>
										{f.name}
									</span>
									<span className="rotl-tn-card-kind">Level 3 {f.kind}</span>
									<span className="rotl-tn-card-line">{f.line}</span>
								</span>
							</Link>
						</li>
					</OpenSection>
				))}
			</ul>

			<h3 className="rotl-tn-subtitle">Under the hood</h3>
			<div className="rotl-tn-strange">
				<p className="rotl-tn-strange-name">Strange Titan 3</p>
				<p className="rotl-tn-card-kind">Level 3 Website</p>
				<ul className="rotl-tn-counters">
					{REBUILD.map((r) => (
						<li key={r.value}>
							{r.label}: {r.value}
						</li>
					))}
				</ul>
				<p className="rotl-tn-strange-note">Counts are rounded.</p>
			</div>
		</section>
	);
}
