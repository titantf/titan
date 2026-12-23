"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
import type { Route } from "next";
import Link from "next/link";

import type { ItemCardProps } from "@/lib/item-slots";
import { normalizeQuality } from "@/lib/items";

import { ItemThumb } from "../item-thumb";

/**
 * An item in a post, comment, reply or forum text (#1429): its picture in the
 * item frame, its name, its quality and kind. It opens the item's own page,
 * and pointing at the picture shows the item's preview. An item without a
 * picture of its own (a name tag, a title) is drawn from its name and colour,
 * as everywhere else.
 */
export function TextItemCard({
	fn,
	href,
	id,
	image,
	name,
	quality,
	type,
}: ItemCardProps) {
	const kind = [
		normalizeQuality(quality) ?? quality,
		type ? itemTypeName(type) : "",
	]
		.filter(Boolean)
		.join(" · ");
	return (
		<Link
			aria-label={kind ? `${name}, ${kind}` : name}
			className="item-card"
			href={href as Route}
		>
			<ItemThumb
				alt={name}
				color={fn || null}
				effect={{ fn, type }}
				image={image}
				preview={
					id ? { function: fn, image, itemId: id, name, quality, type } : false
				}
				quality={quality}
				size={36}
			/>
			<span className="item-card-text">
				<span className="item-card-name">{name}</span>
				{kind ? <span className="item-card-kind">{kind}</span> : null}
			</span>
		</Link>
	);
}
