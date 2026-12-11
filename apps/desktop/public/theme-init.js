// Applies the saved theme before the first paint (no flash). A file rather
// than an inline script: the CSP allows only 'self' scripts.
// Keep in sync with src/lib/theme.ts.
(() => {
	let theme = "dark";
	try {
		theme = localStorage.getItem("theme") || "dark";
	} catch {
		// Storage unavailable: default theme.
	}
	const dark =
		theme === "system"
			? window.matchMedia("(prefers-color-scheme: dark)").matches
			: theme === "dark";
	const root = document.documentElement;
	root.classList.toggle("dark", dark);
	root.classList.toggle("light", !dark);
	root.style.colorScheme = dark ? "dark" : "light";
})();
