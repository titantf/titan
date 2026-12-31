// The tags of a submission, a mission or a vote, as the tag field takes them
// (TagsInput in ./client). The API refuses the whole form over a tag that is
// too long or one too many (apps/server routes/workshop/schemas.ts).

/** The most characters of one tag. */
export const TAG_MAX = 64;

/** The most tags of one thing. */
export const TAGS_MAX = 20;

/** The typed text, where each tag stops at its limit. */
export const cutTags = (draft: string): string =>
	draft
		.split(",")
		.map((tag) => tag.slice(0, TAG_MAX))
		.join(",");

/** The tags with the typed ones added: each once, up to the limit. */
export const withTags = (tags: readonly string[], draft: string): string[] =>
	[
		...new Set([
			...tags,
			...draft
				.split(",")
				.map((tag) => tag.trim())
				.filter(Boolean),
		]),
	].slice(0, TAGS_MAX);
