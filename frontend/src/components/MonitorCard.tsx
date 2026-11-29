import { ExternalLink, Pause, Play, RefreshCw, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import {
	formatRelativeTime,
	formatSslStatus,
	formatTimestamp,
} from "../lib/format";
import type { MonitorSummary, UptimeCheckRecord } from "../lib/types";
import { MonitorStatusBadge, SslBadge } from "./Badges";
import { InfoHint } from "./InfoHint";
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

function getProbeBarColor(check: UptimeCheckRecord): string {
	if (!check.is_up) {
		return "bg-[var(--down)]";
	}
	if (check.latency_ms >= 800) {
		return "bg-[var(--warn)]";
	}
	return "bg-[var(--up)]";
}

function getLatencyTone(latencyMs: number | undefined): string {
	if (latencyMs === undefined) {
		return "text-muted-foreground";
	}
	if (latencyMs >= 800) {
		return "text-[var(--warn)]";
	}
	if (latencyMs <= 250) {
		return "text-[var(--up)]";
	}
	return "text-foreground";
}

export function MonitorCard({
	monitor,
	checking,
	onCheckNow,
	onToggleActive,
	onDelete,
}: MonitorCardProps) {
	const latest = monitor.latest_check;
	const [hoveredProbe, setHoveredProbe] = useState<UptimeCheckRecord | null>(
		null,
	);
	const inspectedProbe = hoveredProbe ?? latest;
	const ssl = formatSslStatus(latest ? latest.ssl_days_remaining : null);

	const accentBorder = !monitor.active
		? "border-border"
		: latest?.is_up === false
			? "border-[color-mix(in_oklab,var(--down)_45%,var(--border))]"
			: latest?.is_up === true
				? "border-[color-mix(in_oklab,var(--up)_28%,var(--border))]"
				: "border-border";

	return (
		<motion.div
			layout
			initial={{ opacity: 0, y: 8 }}
			animate={{ opacity: 1, y: 0 }}
			exit={{ opacity: 0, scale: 0.98 }}
			transition={{ duration: 0.18, ease: "easeOut" }}
		>
			<Card
				className={`h-full justify-between transition-colors ${accentBorder}`}
			>
				<CardHeader className="pb-3">
					<div className="min-w-0">
						<CardTitle className="flex items-center gap-2 truncate text-sm">
							<span
								className={`size-2 shrink-0 rounded-full ${
									!monitor.active
										? "bg-muted-foreground/50"
										: latest?.is_up === true
											? "bg-[var(--up)]"
											: latest?.is_up === false
												? "bg-[var(--down)]"
												: "bg-[var(--warn)]"
								}`}
								aria-hidden="true"
							/>
							<span className="truncate">{monitor.name}</span>
						</CardTitle>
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

				<CardContent className="space-y-3.5 pb-4">
					<div className="grid grid-cols-4 divide-x divide-border rounded-lg border border-border bg-muted/40 py-2 text-center text-xs">
						<div className="px-1.5">
							<div className="text-[10px] text-muted-foreground">Latensi</div>
							<div
								className={`mt-0.5 font-mono font-semibold kz-tabular ${getLatencyTone(latest?.latency_ms)}`}
							>
								{latest ? `${latest.latency_ms}ms` : "—"}
							</div>
						</div>
						<div className="px-1.5">
							<div className="text-[10px] text-muted-foreground">Uptime</div>
							<div className="mt-0.5 font-mono font-semibold kz-tabular">
								{monitor.uptime_pct !== null ? `${monitor.uptime_pct}%` : "—"}
							</div>
						</div>
						<div className="px-1.5">
							<div className="text-[10px] text-muted-foreground">HTTP</div>
							<div className="mt-0.5 font-mono font-semibold kz-tabular">
								{latest
									? latest.status_code > 0
										? latest.status_code
										: "ERR"
									: "—"}
							</div>
						</div>
						<div className="px-1.5">
							<div className="text-[10px] text-muted-foreground">SSL</div>
							<div className="mt-0.5 truncate font-mono font-semibold kz-tabular">
								{latest?.ssl_days_remaining !== null &&
								latest?.ssl_days_remaining !== undefined
									? `${latest.ssl_days_remaining}h`
									: ssl.severity === "neutral"
										? "—"
										: ssl.label}
							</div>
						</div>
					</div>

					<div className="space-y-1.5">
						<div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
							<span className="inline-flex items-center gap-1">
								<span>Heartbeat ({monitor.recent_checks.length}/24 probe)</span>
								<InfoHint
									label={`Penjelasan Heartbeat ${monitor.name}`}
									title="Timeline 24 Probe Terbaru"
									description="Setiap batang mewakili 1 pengecekan poller tiap 30 detik. Hijau = sehat (<800ms), kuning = lambat (>=800ms), merah = gagal/DOWN. Arahkan kursor ke batang untuk detail."
								/>
							</span>
							{latest ? (
								<span title={formatTimestamp(latest.checked_at)}>
									{formatRelativeTime(latest.checked_at)}
								</span>
							) : null}
						</div>

						{monitor.recent_checks.length === 0 ? (
							<div className="flex h-6 items-center justify-center rounded border border-dashed border-border text-[11px] text-muted-foreground">
								Menunggu probe pertama...
							</div>
						) : (
							<>
								<ul
									className="m-0 flex h-6 list-none items-end gap-1 rounded-md border border-border/60 bg-muted/25 p-1"
									aria-label={`Hasil ${monitor.recent_checks.length} probe terakhir untuk ${monitor.name}`}
									onMouseLeave={() => setHoveredProbe(null)}
								>
									{monitor.recent_checks.map((c) => {
										const heightPct = c.is_up
											? Math.min(
													100,
													Math.max(40, Math.round(35 + c.latency_ms / 15)),
												)
											: 100;
										const isSelected = hoveredProbe?.id === c.id;
										return (
											<li
												key={c.id}
												style={{ height: `${heightPct}%` }}
												className={`min-w-1 flex-1 cursor-crosshair rounded-[2px] transition-opacity ${getProbeBarColor(c)} ${
													isSelected
														? "ring-1 ring-foreground opacity-100"
														: "opacity-85 hover:opacity-100"
												}`}
												onMouseEnter={() => setHoveredProbe(c)}
												title={`${c.is_up ? "UP" : "DOWN"} · HTTP ${c.status_code || "ERR"} · ${c.latency_ms}ms · ${formatTimestamp(c.checked_at)}`}
											>
												<span className="sr-only">
													{`${c.is_up ? "UP" : "DOWN"} HTTP ${c.status_code} ${c.latency_ms}ms`}
												</span>
											</li>
										);
									})}
								</ul>

								{inspectedProbe ? (
									<div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-[11px] text-muted-foreground kz-tabular">
										<span className="whitespace-nowrap">
											<strong
												className={
													inspectedProbe.is_up
														? "text-[var(--up)]"
														: "text-[var(--down)]"
												}
											>
												{inspectedProbe.is_up ? "UP" : "DOWN"}
											</strong>{" "}
											· HTTP {inspectedProbe.status_code || "ERR"} ·{" "}
											{inspectedProbe.latency_ms}ms
										</span>
										<span className="whitespace-nowrap">
											{hoveredProbe ? "Terpilih: " : ""}
											{formatTimestamp(inspectedProbe.checked_at)}
										</span>
									</div>
								) : null}
							</>
						)}
					</div>

					{latest?.error_message ? (
						<output className="block rounded-md border border-[color-mix(in_oklab,var(--down)_38%,var(--border))] bg-[color-mix(in_oklab,var(--down)_10%,transparent)] px-2.5 py-2 font-mono text-[11px] leading-relaxed text-[var(--down)] break-words">
							{latest.error_message}
						</output>
					) : null}
				</CardContent>

				<CardFooter className="flex-wrap justify-between gap-2 bg-muted/20 py-2.5">
					<div className="inline-flex items-center gap-1">
						<SslBadge days={latest ? latest.ssl_days_remaining : null} />
						<InfoHint
							label={`Status SSL ${monitor.name}`}
							title="Pemantauan Sertifikat TLS/SSL"
							description="Kuzunoha memeriksa masa kedaluwarsa sertifikat HTTPS secara otomatis. Status berubah menjadi peringatan saat sisa masa aktif <= 14 hari."
						/>
					</div>
					<div className="flex items-center gap-1">
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => onCheckNow(monitor)}
							disabled={checking}
							aria-label={`Cek ${monitor.name} sekarang`}
						>
							<RefreshCw
								className={checking ? "animate-spin" : ""}
								aria-hidden="true"
							/>
							Cek
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							onClick={() => onToggleActive(monitor)}
							aria-label={
								monitor.active
									? `Jeda ${monitor.name}`
									: `Aktifkan ${monitor.name}`
							}
							title={monitor.active ? "Jeda polling" : "Lanjutkan polling"}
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
							aria-label={`Hapus ${monitor.name}`}
							title="Hapus target"
						>
							<Trash2 aria-hidden="true" />
						</Button>
					</div>
				</CardFooter>
			</Card>
		</motion.div>
	);
}
