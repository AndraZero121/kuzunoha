import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import type { ReactNode } from "react";

interface InlineAlertProps {
	variant?: "error" | "warning" | "info" | "success";
	title?: string;
	message: string;
	action?: ReactNode;
}

const STYLES = {
	error:
		"border-[color-mix(in_oklab,var(--down)_45%,var(--border))] bg-[color-mix(in_oklab,var(--down)_10%,transparent)] text-foreground",
	warning:
		"border-[color-mix(in_oklab,var(--warn)_45%,var(--border))] bg-[color-mix(in_oklab,var(--warn)_10%,transparent)] text-foreground",
	info: "border-[color-mix(in_oklab,var(--chart-1)_40%,var(--border))] bg-[color-mix(in_oklab,var(--chart-1)_8%,transparent)] text-foreground",
	success:
		"border-[color-mix(in_oklab,var(--up)_45%,var(--border))] bg-[color-mix(in_oklab,var(--up)_10%,transparent)] text-foreground",
} as const;

export function InlineAlert({
	variant = "error",
	title,
	message,
	action,
}: InlineAlertProps) {
	const Icon =
		variant === "error"
			? AlertCircle
			: variant === "warning"
				? AlertTriangle
				: variant === "success"
					? CheckCircle2
					: Info;

	const iconColor =
		variant === "error"
			? "text-[var(--down)]"
			: variant === "warning"
				? "text-[var(--warn)]"
				: variant === "success"
					? "text-[var(--up)]"
					: "text-[var(--chart-1)]";

	return (
		<div
			role={variant === "error" || variant === "warning" ? "alert" : "status"}
			className={`flex flex-col gap-2 rounded-lg border p-3 text-xs sm:flex-row sm:items-start sm:justify-between ${STYLES[variant]}`}
		>
			<div className="flex items-start gap-2.5">
				<Icon
					className={`mt-0.5 size-4 shrink-0 ${iconColor}`}
					aria-hidden="true"
				/>
				<div className="min-w-0 space-y-0.5">
					{title ? <div className="font-semibold">{title}</div> : null}
					<p className="m-0 break-words leading-relaxed text-muted-foreground">
						{message}
					</p>
				</div>
			</div>
			{action ? <div className="shrink-0 sm:pl-2">{action}</div> : null}
		</div>
	);
}
