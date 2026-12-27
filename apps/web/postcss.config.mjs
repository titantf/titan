/** `text-[13px]`, also behind `sm:` and the like, as it stands in a selector. */
const PX_TEXT = /text-\\\[[\d.]+px\\\]/;
const PX = /^([\d.]+)px$/;
const REM = 16;

/**
 * A size in px stays as small as it was when a player makes the text of the
 * browser larger. The sizes in the classes stay in px, as they are drawn; the
 * page gets them in rem. The same size at the usual setting (#2732).
 */
const textInRem = {
	postcssPlugin: "text-in-rem",
	OnceExit(root) {
		root.walkRules(PX_TEXT, (rule) => {
			rule.walkDecls("font-size", (decl) => {
				decl.value = decl.value.replace(PX, (_, px) => `${px / REM}rem`);
			});
		});
	},
};

const config = {
	plugins: ["@tailwindcss/postcss", textInRem],
};

export default config;
