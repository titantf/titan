// Pictures that ship inside the app (assets/drawn): Metro turns the import
// into the number <Image source> takes.
declare module "*.webp" {
	const source: number;
	export default source;
}
