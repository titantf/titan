/** A line of a quote block, at the top level of a message. */
const QUOTE_LINE = /^ {0,3}>/;

/** A message without its quoted lines (#1233): what its author wrote. */
export const withoutQuotes = (message: string): string =>
	message
		.split("\n")
		.filter((line) => !QUOTE_LINE.test(line))
		.join("\n");
