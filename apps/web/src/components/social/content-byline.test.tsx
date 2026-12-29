/// <reference types="bun" />
// The byline of a blog post: the author's picture and name are one piece, so
// a narrow screen never leaves the picture on the line above the name.
import { describe, expect, test } from "bun:test";
import { isValidElement, type ReactElement, type ReactNode } from "react";

import { AuthorAvatar, AuthorLine } from "@/components/social/author";
import type { AuthorSummary } from "@/components/social/types";
import { ContentByline } from "./content-byline";

const AUTHOR: AuthorSummary = {
	avatar: "",
	badge: null,
	id: "demo",
	legacyId: null,
	level: 1,
	name: "Demo Player",
	nameColor: "",
	plus: false,
	role: "user",
	steamId: "76561198000000001",
	username: null,
};

type Element = ReactElement<{ children?: ReactNode }>;

/** The elements directly inside a node. */
const inside = (node: ReactNode): Element[] =>
	(Array.isArray(node) ? node : [node]).flatMap((child) =>
		isValidElement<{ children?: ReactNode }>(child) ? [child] : []
	);

const pieces = (author: AuthorSummary | null) =>
	inside(
		ContentByline({ author, publishedAt: "2026-01-02T00:00:00.000Z" }).props
			.children
	);

describe("ContentByline", () => {
	test("keeps the picture right beside the name", () => {
		const [, writer] = pieces(AUTHOR);
		const types = inside(writer?.props.children).map((part) => part.type);
		expect(types.slice(-2)).toEqual([AuthorAvatar, AuthorLine]);
	});

	test("shows only the date without an author", () => {
		expect(pieces(null)).toHaveLength(1);
	});
});
