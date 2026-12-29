// The poll a new forum thread or activity post (#354) may carry.
import {
	hasSameOptions,
	POLL_DURATIONS,
	POLL_MAX_OPTIONS,
	POLL_MIN_OPTIONS,
	POLL_OPTION_MAX,
	POLL_QUESTION_MAX,
	SAME_OPTIONS_MESSAGE,
} from "@hype/contracts/polls";
import { z } from "zod";

import { text } from "./forum/shared";

const pollSchema = z.object({
	length: z
		.number()
		.int()
		.refine((n) => POLL_DURATIONS.includes(n), {
			message: "Invalid poll duration",
		}),
	options: z
		.array(text(POLL_OPTION_MAX))
		.max(POLL_MAX_OPTIONS)
		.transform((list) => list.filter(Boolean))
		.refine((list) => list.length >= POLL_MIN_OPTIONS, {
			message: `A poll needs at least ${POLL_MIN_OPTIONS} options`,
		})
		.refine((list) => !hasSameOptions(list), {
			message: SAME_OPTIONS_MESSAGE,
		}),
	question: text(POLL_QUESTION_MAX).refine(Boolean, {
		message: "Poll question required",
	}),
});

/** The field itself, for a body to `extend`: left out or null without one. */
export const pollChoiceShape = { poll: pollSchema.nullish() };
