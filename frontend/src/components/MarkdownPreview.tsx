import type { ReactNode } from "react";

function renderInlineSpans(text: string): ReactNode[] {
	const nodes: ReactNode[] = [];
	const pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g;
	let lastIndex = 0;
	let idx = 0;

	for (const match of text.matchAll(pattern)) {
		const offset = match.index ?? 0;
		if (offset > lastIndex) {
			nodes.push(text.slice(lastIndex, offset));
		}
		const token = match[0];
		if (token.startsWith("`") && token.endsWith("`")) {
			nodes.push(
				<code
					key={`c-${idx}`}
					className="rounded border border-border/70 bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground"
				>
					{token.slice(1, -1)}
				</code>,
			);
		} else if (token.startsWith("**") && token.endsWith("**")) {
			nodes.push(
				<strong key={`b-${idx}`} className="font-semibold text-foreground">
					{token.slice(2, -2)}
				</strong>,
			);
		}
		lastIndex = offset + token.length;
		idx += 1;
	}

	if (lastIndex < text.length) {
		nodes.push(text.slice(lastIndex));
	}

	return nodes;
}

/**
 * Pure-React safe Markdown renderer for AI telemetry digests (zero dangerouslySetInnerHTML).
 */
export function MarkdownPreview({ markdown }: { markdown: string }) {
	const blocks: ReactNode[] = [];
	let listItems: Array<{ key: string; text: string }> = [];
	let blockIdx = 0;

	const flushList = () => {
		if (listItems.length === 0) {
			return;
		}
		blocks.push(
			<ul
				key={`ul-${blockIdx}`}
				className="my-2 list-disc space-y-1.5 pl-5 text-sm text-foreground/90"
			>
				{listItems.map((item) => (
					<li key={item.key} className="leading-relaxed">
						{renderInlineSpans(item.text)}
					</li>
				))}
			</ul>,
		);
		listItems = [];
		blockIdx += 1;
	};

	let lineNumber = 0;
	for (const rawLine of markdown.split("\n")) {
		lineNumber += 1;
		const line = rawLine.trim();
		if (!line) {
			flushList();
			continue;
		}

		if (line.startsWith("### ")) {
			flushList();
			blocks.push(
				<h3
					key={`h3-${blockIdx}`}
					className="mt-4 mb-1.5 text-sm font-semibold tracking-tight text-foreground"
				>
					{renderInlineSpans(line.slice(4))}
				</h3>,
			);
			blockIdx += 1;
		} else if (line.startsWith("## ") || line.startsWith("# ")) {
			flushList();
			const content = line.startsWith("## ") ? line.slice(3) : line.slice(2);
			blocks.push(
				<h2
					key={`h2-${blockIdx}`}
					className="mt-3 mb-2 border-b border-border/70 pb-1.5 text-base font-semibold tracking-tight text-foreground"
				>
					{renderInlineSpans(content)}
				</h2>,
			);
			blockIdx += 1;
		} else if (line.startsWith("- ") || line.startsWith("* ")) {
			listItems.push({ key: `li-${lineNumber}`, text: line.slice(2) });
		} else {
			flushList();
			blocks.push(
				<p
					key={`p-${blockIdx}`}
					className="my-2 text-sm leading-relaxed text-foreground/90"
				>
					{renderInlineSpans(line)}
				</p>,
			);
			blockIdx += 1;
		}
	}

	flushList();

	return <div className="space-y-1">{blocks}</div>;
}
