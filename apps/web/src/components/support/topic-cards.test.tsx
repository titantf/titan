/// <reference types="bun" />
// The topics of the support page: every title and question is a row a finger
// can press, and every topic and question is there.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { HELP_TOPICS } from "./help-topics";
import { TopicCards } from "./topic-cards";

const LINK = /<a [^>]*>/g;
const FINGER_ROW = /pointer-coarse:block pointer-coarse:py-\[14px\]/;

describe("TopicCards", () => {
	const links = renderToStaticMarkup(<TopicCards />).match(LINK) ?? [];

	test("links every topic and every question", () => {
		const questions = HELP_TOPICS.flatMap((topic) => topic.questions);
		expect(links).toHaveLength(HELP_TOPICS.length + questions.length);
	});

	test("makes each link a tall row on a touch screen", () => {
		expect(links.filter((link) => !FINGER_ROW.test(link))).toEqual([]);
	});
});
