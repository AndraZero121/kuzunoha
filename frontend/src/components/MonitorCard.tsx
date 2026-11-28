import { ExternalLink, Pause, Play, RefreshCw, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { formatRelativeTime, formatTimestamp } from "../lib/format";
import type { MonitorSummary } from "../lib/types";
import { MonitorStatusBadge, SslBadge } from "./Badges";
import { Button } from "./ui/button";
import {
	Card,
	CardAction,
	CardContent,
	CardFooter,
	CardHeader,
	CardTitle,
} from "./ui/card";

interface MonitorCardProps {
	monitor: MonitorSummary;
	checking: boolean;
	onCheckNow: (monitor: MonitorSummary) => void;
	onToggleActive: (monitor: MonitorSummary) => void;
	onDelete: (monitor: MonitorSummary) => void;
}

export function MonitorCard({
	monitor,
	checking,
	onCheckNow,
	onToggleActive,
	onDelete,
}: MonitorCardProps) {
	const latest = monitor.latest_check;

	return (
		<motion.div
			layout
			initial={{ opacity: 0, y: 8 }}
			animate={{ opacity: 1, y: 0 }}
			exit={{ opacity: 0, scale: 0.98 }}
			transition={{ duration: 0.18, ease: "easeOut" }}
		>
			<Card className="h-full justify-between">
				<CardHeader className="pb-3">
					<div className="min-w-0">
						<CardTitle className="truncate text-sm">{monitor.name}</CardTitle>
						<a
							href={monitor.url}
							target="_blank"
							rel="noreferrer"
							className="mt-1 inline-flex max-w-full items-center gap-1 truncate font-mono text-[11px] text-muted-foreground hover:text-foreground"
						>
							<span className="truncate">{monitor.url}</span>
							<ExternalLink className="size-3 shrink-0" aria-hidden="true" />
						</a>
					</div>
					<CardAction>
						<MonitorStatusBadge
							active={monitor.active}
							isUp={latest ? latest.is_up : null}
						/>
					</CardAction>
				</CardHeader>

				<CardContent className="space-y-3 pb-4">
					<div className="grid grid-cols-3 divide-x divide-border rounded-lg border border-border bg-muted/40 py-2 text-center text-xs">
						<div className="px-2">
							<div className="text-[11px] text-muted-foreground">Latency</div>
							<div className="mt-0.5 font-mono font-semibold kz-tabular">
								{latest ? `${latest.latency_ms}ms` : "—"}
							</div>
						</div>
						<div className="px-2">
							<div className="text-[11px] text-muted-foreground">Uptime</div>
							<div className="mt-0.5 font-mono font-semibold kz-tabular">
								{monitor.uptime_pct !== null ? `${monitor.uptime_pct}%` : "—"}
							</div>
						</div>
						<div className="px-2">
							<div className="text-[11px] text-muted-foreground">HTTP</div>
							<div className="mt-0.5 font-mono font-semibold kz-tabular">
								{latest
									? latest.status_code > 0
										? latest.status_code
										: "ERR"
									: "—"}
							</div>
						</div>
					</div>

					<div>
						<div className="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
							<span>Recent probes ({monitor.recent_checks.length}/24)</span>
							{latest ? (
								<span>{formatRelativeTime(latest.checked_at)}</span>
							) : null}
						</div>
						{monitor.recent_checks.length === 0 ? (
							<div className="flex h-3 items-center justify-center rounded border border-dashed border-border text-[10px] text-muted-foreground">
								Pending
							</div>
						) : (
							<ul
								className="m-0 flex h-3 list-none items-stretch gap-1 p-0"
								aria-label={`Last ${monitor.recent_checks.length} probe results`}
							>
								{monitor.recent_checks.map((c) => (
									<li
										key={c.id}
										className={`flex-1 rounded-[2px] ${
											c.is_up ? "bg-[var(--up)]" : "bg-[var(--down)]"
										}`}
										title={`${c.is_up ? "UP" : "DOWN"} · HTTP ${c.status_code} · ${c.latency_ms}ms · ${formatTimestamp(c.checked_at)}`}
									>
										<span className="sr-only">
											{`${c.is_up ? "UP" : "DOWN"} HTTP ${c.status_code} ${c.latency_ms}ms`}
										</span>
									</li>
								))}
							</ul>
						)}
					</div>

					{latest?.error_message ? (
						<output className="block rounded-md border border-[color-mix(in_oklab,var(--down)_35%,var(--border))] bg-[color-mix(in_oklab,var(--down)_10%,transparent)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--down)]">
							{latest.error_message}
						</output>
					) : null}
				</CardContent>

				<CardFooter className="flex-wrap justify-between gap-2 bg-muted/20 py-2.5">
					<SslBadge days={latest ? latest.ssl_days_remaining : null} />
					<div className="flex items-center gap-1">
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => onCheckNow(monitor)}
							disabled={checking}
							aria-label={`Check ${monitor.name} now`}
						>
							<RefreshCw
								className={checking ? "animate-spin" : ""}
								aria-hidden="true"
							/>
							Check
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							onClick={() => onToggleActive(monitor)}
							aria-label={
								monitor.active
									? `Pause ${monitor.name}`
									: `Resume ${monitor.name}`
							}
						>
							{monitor.active ? (
								<Pause aria-hidden="true" />
							) : (
								<Play aria-hidden="true" />
							)}
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							className="text-[var(--down)] hover:bg-[color-mix(in_oklab,var(--down)_12%,transparent)] hover:text-[var(--down)]"
							onClick={() => onDelete(monitor)}
							aria-label={`Delete ${monitor.name}`}
						>
							<Trash2 aria-hidden="true" />
						</Button>
					</div>
				</CardFooter>
			</Card>
		</motion.div>
	);
}
