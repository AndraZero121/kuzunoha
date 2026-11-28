import $ from "jquery";

declare global {
	interface Window {
		jQuery?: typeof $;
		$?: typeof $;
	}
}

if (typeof window !== "undefined") {
	window.jQuery = $;
	window.$ = $;
}

export default $;
