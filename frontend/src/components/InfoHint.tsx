import { Info } from "lucide-react";
import { useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

interface InfoHintProps {
	label: string;
	title?: string;
	description: string;
	side?: "top" | "bottom" | "left" | "right";
	className?: string;
}

/**
 * Accessible hover/focus/tap info toggletip for urgent metrics and configuration fields.
 * Uses explicit type="button", accessible aria-label, and supports click-pin on touch screens.
 */
export function InfoHint({
	label,
	title,
	description,
	side = "top",
	className = "",
}: InfoHintProps) {
	const [hoverOpen, setHoverOpen] = useState(false);
	const [pinned, setPinned] = useState(false);

	const open = pinned || hoverOpen;

	return (
		<Tooltip
			open={open}
			onOpenChange={(next) => {
				setHoverOpen(next);
				if (!next) {
					setPinned(false);
				}
			}}
		>
			<TooltipTrigger asChild>
				<button
					type="button"
					aria-label={label}
					aria-expanded={open}
					onClick={(e) => {
						e.stopPropagation();
						setPinned((prev) => !prev);
					}}
					className={`inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:text-foreground ${className}`}
				>
					<Info className="size-3.5" aria-hidden="true" />
				</button>
			</TooltipTrigger>
			<TooltipContent side={side} className="space-y-1">
				{title ? (
					<div className="font-semibold text-foreground">{title}</div>
				) : null}
				<p className="m-0 font-normal text-muted-foreground">{description}</p>
			</TooltipContent>
		</Tooltip>
	);
}
