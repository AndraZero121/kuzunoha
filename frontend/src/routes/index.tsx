import { createFileRoute, Link } from "@tanstack/react-router";
import {
	Activity,
	AlertTriangle,
	ArrowUpRight,
	Gauge,
	ScrollText,
	Search,
	ShieldCheck,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useId, useMemo, useState } from "react";
import { LogLevelBadge } from "../components/Badges";
import { ConfirmDeleteDialog } from "../components/ConfirmDeleteDialog";
import { InfoHint } from "../components/InfoHint";
import { MonitorCard } from "../components/MonitorCard";
import { TelemetryCharts } from "../components/TelemetryCharts";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
	Card,
	CardAction,
	CardDescription,
	CardHeader,
	CardTitle,
} from "../components/ui/card";
import { Input } from "../components/ui/input";
import { deleteMonitor, triggerMonitorCheck, updateMonitor } from "../lib/api";
import { formatRelativeTime, formatTimestamp } from "../lib/format";
import { useTelemetry } from "../lib/telemetry-context";
import { notify } from "../lib/toast";
import type { MonitorSummary } from "../lib/types";

export const Route = createFileRoute("/")({ component: OverviewPage });

const LEVEL_FILTERS = ["ALL", "ERROR", "WARN", "INFO", "DEBUG"] as const;

function OverviewPage() {
	const {
		monitors,
		logs,
		totalLogs,
		levelCounts,
		loading,
		apiKey,
		refreshMonitors,
		setInspectedLog,
		handleApiError,
	} = useTelemetry();

	const [levelFilter, setLevelFilter] = useState<string>("ALL");
	const [searchQuery, setSearchQuery] = useState("");
	const [checkingId, setCheckingId] = useState<number | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<MonitorSummary | null>(null);
	const [deleting, setDeleting] = useState(false);

	const searchId = useId();
	const logTableTitleId = useId();

	const stats = useMemo(() => {
		const activeMonitors = monitors.filter((m) => m.active);
		const upCount = activeMonitors.filter(
			(m) => m.latest_check?.is_up === true,
		).length;
		const downCount = activeMonitors.filter(
			(m) => m.latest_check?.is_up === false,
		).length;

		const latencies = monitors
			.map((m) => m.latest_check?.latency_ms)
			.filter((v): v is number => typeof v === "number")
			.sort((a, b) => a - b);
		const avgLatency =
			latencies.length > 0
				? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
				: null;
		const p95Latency =
			latencies.length > 0
				? (latencies[
						Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))
					] ?? null)
				: null;

		const sslDays = monitors
			.map((m) => m.latest_check?.ssl_days_remaining)
			.filter((v): v is number => typeof v === "number");
		const sslAlerts = sslDays.filter((d) => d <= 14).length;
		const minSslDays = sslDays.length > 0 ? Math.min(...sslDays) : null;

		const errorCount = (levelCounts.ERROR ?? 0) + (levelCounts.FATAL ?? 0);

		return {
			totalMonitors: monitors.length,
			activeCount: activeMonitors.length,
			upCount,
			downCount,
			avgLatency,
			p95Latency,
			sslAlerts,
			minSslDays,
			errorCount,
		};
	}, [monitors, levelCounts]);

	const filteredLogs = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		return logs
			.filter((log) => {
				if (levelFilter !== "ALL" && log.level.toUpperCase() !== levelFilter) {
					return false;
				}
				if (!q) {
					return true;
				}
				return (
					log.service.toLowerCase().includes(q) ||
					log.message.toLowerCase().includes(q) ||
					(log.ticket_id ?? "").toLowerCase().includes(q) ||
					(log.trace_id ?? "").toLowerCase().includes(q) ||
					(log.environment ?? "").toLowerCase().includes(q) ||
					(log.metadata ?? "").toLowerCase().includes(q)
				);
			})
			.slice(0, 40);
	}, [logs, levelFilter, searchQuery]);

	const handleCheckNow = async (monitor: MonitorSummary) => {
		setCheckingId(monitor.id);
		try {
			const res = await triggerMonitorCheck(apiKey, monitor.id);
			if (res.type === "Uptime") {
				if (res.payload.is_up) {
					notify.success(
						`${monitor.name} merespons HTTP ${res.payload.status} dalam ${res.payload.latency_ms}ms`,
						"Probe Sukses",
					);
				} else {
					notify.error(
						`${monitor.name}: ${res.payload.error ?? `HTTP ${res.payload.status}`}`,
						"Probe Gagal",
					);
				}
			}
		} catch (err) {
			handleApiError(err, "Probe Instan Gagal");
		} finally {
			setCheckingId(null);
		}
	};

	const handleToggleActive = async (monitor: MonitorSummary) => {
		try {
			const updated = await updateMonitor(apiKey, monitor.id, {
				active: !monitor.active,
			});
			await refreshMonitors();
			notify.info(
				`${updated.name} kini ${updated.active ? "aktif dipantau" : "dijeda"}`,
				"Monitor Diperbarui",
			);
		} catch (err) {
			handleApiError(err, "Gagal Memperbarui Monitor");
		}
	};

	const handleConfirmDelete = async () => {
		if (!deleteTarget) {
			return;
		}
		setDeleting(true);
		try {
			await deleteMonitor(apiKey, deleteTarget.id);
			await refreshMonitors();
			notify.success(
				`Monitor "${deleteTarget.name}" dihapus`,
				"Monitor Dihapus",
			);
			setDeleteTarget(null);
		} catch (err) {
			handleApiError(err, "Gagal Menghapus Monitor");
		} finally {
			setDeleting(false);
		}
	};

	return (
		<div className="space-y-6">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
				<div>
					<h1 className="kz-page-title font-semibold tracking-tight text-foreground">
						Ringkasan Telemetri Sistem
					</h1>
					<p className="mt-1 text-xs text-muted-foreground sm:text-sm">
						Pantau ketersediaan endpoint, latensi respons, validitas SSL, dan
						aliran log insiden dalam satu layar real-time.
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button variant="outline" size="sm" asChild>
						<Link to="/monitors">
							Kelola Monitor
							<ArrowUpRight aria-hidden="true" />
						</Link>
					</Button>
					<Button variant="outline" size="sm" asChild>
						<Link to="/stream">
							Live Stream
							<ArrowUpRight aria-hidden="true" />
						</Link>
					</Button>
					<Button variant="outline" size="sm" asChild>
						<Link to="/logs">
							Logs &amp; Tiket
							<ArrowUpRight aria-hidden="true" />
						</Link>
					</Button>
				</div>
			</div>

			{/* Architectural Metric Strip (2x2 mobile/tablet, 4x1 desktop) */}
			<section aria-label="Metrik telemetri utama">
				<Card className="overflow-hidden">
					<div className="grid grid-cols-2 lg:grid-cols-4">
						<div className="flex items-start justify-between border-r border-b border-border p-3.5 sm:p-4 lg:border-b-0">
							<div className="min-w-0">
								<div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
									<span>Ketersediaan</span>
									<InfoHint
										label="Penjelasan metrik Ketersediaan"
										title="Target UP vs Aktif"
										description="Menghitung target monitor aktif yang mengembalikan status sehat (HTTP 2xx/3xx). Target DOWN memicu notifikasi real-time & Discord."
									/>
								</div>
								<div className="mt-1.5 font-mono text-xl font-bold sm:text-2xl kz-tabular">
									{stats.upCount}/{stats.activeCount}
								</div>
								<div className="mt-1 text-[11px] text-muted-foreground sm:text-xs">
									{stats.downCount > 0 ? (
										<span className="font-medium text-[var(--down)]">
											{stats.downCount} target sedang down
										</span>
									) : (
										<span>dari {stats.totalMonitors} total target</span>
									)}
								</div>
							</div>
							<Activity
								className="size-4 shrink-0 text-[var(--up)]"
								aria-hidden="true"
							/>
						</div>

						<div className="flex items-start justify-between border-b border-border p-3.5 sm:p-4 lg:border-r lg:border-b-0">
							<div className="min-w-0">
								<div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
									<span>Latensi Probe</span>
									<InfoHint
										label="Penjelasan metrik Latensi Probe"
										title="Rata-rata & P95 Latensi"
										description="Waktu respons round-trip dari probe terbaru ke semua endpoint aktif. P95 memperlihatkan ambang latensi pada kondisi lambat."
									/>
								</div>
								<div className="mt-1.5 font-mono text-xl font-bold sm:text-2xl kz-tabular">
									{stats.avgLatency !== null ? `${stats.avgLatency}ms` : "—"}
								</div>
								<div className="mt-1 text-[11px] text-muted-foreground sm:text-xs kz-tabular">
									{stats.p95Latency !== null
										? `p95: ${stats.p95Latency}ms · probe terakhir`
										: "menunggu sampel probe"}
								</div>
							</div>
							<Gauge
								className="size-4 shrink-0 text-[var(--chart-1)]"
								aria-hidden="true"
							/>
						</div>

						<div className="flex items-start justify-between border-r border-border p-3.5 sm:p-4">
							<div className="min-w-0">
								<div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
									<span>Total Log &amp; Error</span>
									<InfoHint
										label="Penjelasan metrik Total Log"
										title="Penyimpanan Log & Auto-Tiket"
										description="Total log tersimpan di SQLite WAL (dipangkas sesuai RETENTION_DAYS). Log ERROR/FATAL otomatis membuka Ticket ID (KZN-...)."
									/>
								</div>
								<div className="mt-1.5 font-mono text-xl font-bold sm:text-2xl kz-tabular">
									{totalLogs.toLocaleString()}
								</div>
								<div className="mt-1 text-[11px] text-muted-foreground sm:text-xs">
									{stats.errorCount > 0 ? (
										<Link
											to="/logs"
											className="inline-flex items-center gap-1 font-medium text-[var(--down)] hover:underline kz-tabular"
										>
											<AlertTriangle className="size-3" aria-hidden="true" />
											{stats.errorCount} error/fatal
										</Link>
									) : (
										<span>0 log error tercatat</span>
									)}
								</div>
							</div>
							<ScrollText
								className="size-4 shrink-0 text-muted-foreground"
								aria-hidden="true"
							/>
						</div>

						<div className="flex items-start justify-between p-3.5 sm:p-4">
							<div className="min-w-0">
								<div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
									<span>Keamanan SSL</span>
									<InfoHint
										label="Penjelasan metrik Keamanan SSL"
										title="Peringatan Sertifikat TLS"
										description="Memantau sisa hari sertifikat X.509 pada target HTTPS. Peringatan aktif jika masa berlaku <= 14 hari."
									/>
								</div>
								<div className="mt-1.5 font-mono text-xl font-bold sm:text-2xl kz-tabular">
									{stats.sslAlerts}
								</div>
								<div className="mt-1 text-[11px] text-muted-foreground sm:text-xs kz-tabular">
									{stats.sslAlerts > 0 ? (
										<span className="font-medium text-[var(--warn)]">
											{stats.sslAlerts} akan berakhir &le;14h
										</span>
									) : stats.minSslDays !== null ? (
										<span>aman (min {stats.minSslDays}h lagi)</span>
									) : (
										<span>tidak ada target HTTPS</span>
									)}
								</div>
							</div>
							<ShieldCheck
								className={`size-4 shrink-0 ${stats.sslAlerts > 0 ? "text-[var(--warn)]" : "text-[var(--up)]"}`}
								aria-hidden="true"
							/>
						</div>
					</div>
				</Card>
			</section>

			{/* Real-time Shadcn + Recharts visualizations */}
			<TelemetryCharts />

			{/* Monitored Endpoints */}
			<section className="space-y-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex items-center gap-1.5">
						<h2 className="text-base font-semibold tracking-tight text-foreground">
							Status Endpoint Terpantau
						</h2>
						<InfoHint
							label="Penjelasan daftar monitor endpoint"
							title="Pemantauan Otomatis Tiap 30 Detik"
							description="Poller Rust melakukan pemeriksaan HTTP/HTTPS secara paralel setiap 30 detik. Klik Cek pada kartu untuk uji instan tanpa menunggu jadwal."
						/>
					</div>
					<span className="text-xs text-muted-foreground">
						Poller latar belakang: interval 30s
					</span>
				</div>

				{loading ? (
					<Card className="p-8 text-center text-sm text-muted-foreground">
						Memuat daftar monitor telemetri...
					</Card>
				) : monitors.length === 0 ? (
					<Card className="p-8 text-center">
						<p className="text-sm text-muted-foreground">
							Belum ada endpoint yang dikonfigurasi untuk dipantau.
						</p>
						<Button size="sm" className="mt-3" asChild>
							<Link to="/monitors">Tambah Monitor Pertama</Link>
						</Button>
					</Card>
				) : (
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
						<AnimatePresence initial={false}>
							{monitors.map((monitor) => (
								<MonitorCard
									key={monitor.id}
									monitor={monitor}
									checking={checkingId === monitor.id}
									onCheckNow={(m) => void handleCheckNow(m)}
									onToggleActive={(m) => void handleToggleActive(m)}
									onDelete={(m) => setDeleteTarget(m)}
								/>
							))}
						</AnimatePresence>
					</div>
				)}
			</section>

			{/* Live Telemetry Log Feed */}
			<Card className="overflow-hidden">
				<CardHeader className="border-b border-border/70 pb-3">
					<div className="flex items-center gap-1.5">
						<CardTitle id={logTableTitleId} className="text-base">
							Umpan Log Telemetri Terbaru
						</CardTitle>
						<InfoHint
							label="Penjelasan umpan log terbaru"
							title="Live Feed & Inspeksi JSON"
							description="Menampilkan hingga 40 log terbaru dari SQLite + event SSE instan. Klik baris mana pun untuk membaca metadata JSON, Trace ID, dan host secara lengkap."
						/>
					</div>
					<CardDescription>
						Klik baris log untuk memeriksa payload JSON, Trace ID, serta Ticket
						ID terkait.
					</CardDescription>
					<CardAction>
						<Button variant="outline" size="sm" asChild>
							<Link to="/logs">Buka Semua Log &amp; Tiket</Link>
						</Button>
					</CardAction>
				</CardHeader>

				<div className="flex flex-col gap-3 border-b border-border bg-muted/20 px-4 py-3 md:flex-row md:items-center md:justify-between">
					<div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/60 p-1">
						{LEVEL_FILTERS.map((lvl) => {
							const active = levelFilter === lvl;
							return (
								<button
									key={lvl}
									type="button"
									onClick={() => setLevelFilter(lvl)}
									className={`relative inline-flex h-7 cursor-pointer items-center justify-center rounded-md px-2.5 text-xs font-medium leading-none transition-colors ${
										active
											? "text-primary-foreground"
											: "text-muted-foreground hover:text-foreground"
									}`}
								>
									{active ? (
										<motion.span
											layoutId="overview-level-pill"
											transition={{
												type: "spring",
												stiffness: 420,
												damping: 32,
											}}
											className="absolute inset-0 rounded-md bg-primary"
										/>
									) : null}
									<span className="relative z-10">{lvl}</span>
								</button>
							);
						})}
					</div>

					<div className="relative w-full md:w-72">
						<label htmlFor={searchId} className="sr-only">
							Saring log live
						</label>
						<Search
							className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
							aria-hidden="true"
						/>
						<Input
							id={searchId}
							type="search"
							autoCorrect="off"
							autoCapitalize="none"
							spellCheck={false}
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
							placeholder="Cari service, Ticket ID, pesan..."
							className="h-8 pl-9 text-xs"
						/>
					</div>
				</div>

				<section
					// biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable table region requires keyboard focusability
					tabIndex={0}
					aria-labelledby={logTableTitleId}
					className="telemetry-table-wrap"
				>
					<table className="telemetry-table telemetry-table--stack">
						<caption className="sr-only">
							Entri log telemetri terbaru dan real-time
						</caption>
						<thead>
							<tr>
								<th scope="col">Waktu</th>
								<th scope="col">Level</th>
								<th scope="col">Service</th>
								<th scope="col">Pesan &amp; Tiket</th>
							</tr>
						</thead>
						<tbody>
							{filteredLogs.length === 0 ? (
								<tr>
									<td
										colSpan={4}
										className="py-8 text-center text-sm text-muted-foreground"
									>
										Belum ada log yang cocok dengan filter. Klik tombol{" "}
										<strong>Test Log</strong> di pojok kanan atas untuk menguji
										pengiriman log.
									</td>
								</tr>
							) : (
								<AnimatePresence initial={false}>
									{filteredLogs.map((log) => (
										<motion.tr
											key={log.id}
											initial={{ opacity: 0, y: -4 }}
											animate={{ opacity: 1, y: 0 }}
											exit={{ opacity: 0 }}
											transition={{ duration: 0.14 }}
											onClick={() => setInspectedLog(log)}
											className="cursor-pointer"
										>
											<th
												scope="row"
												data-label="Waktu"
												className="font-mono text-xs font-normal whitespace-nowrap text-muted-foreground kz-tabular"
												title={formatTimestamp(log.created_at)}
											>
												{formatRelativeTime(log.created_at)}
											</th>
											<td data-label="Level">
												<LogLevelBadge level={log.level} />
											</td>
											<td data-label="Service">
												<span className="whitespace-nowrap rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-xs">
													{log.service}
												</span>
											</td>
											<td
												data-label="Pesan"
												className="max-w-full break-words text-sm sm:max-w-xl sm:truncate"
											>
												{log.ticket_id ? (
													<Badge
														variant="warning"
														className="mr-1.5 font-mono text-[10px]"
													>
														{log.ticket_id}
													</Badge>
												) : null}
												{log.message}
											</td>
										</motion.tr>
									))}
								</AnimatePresence>
							)}
						</tbody>
					</table>
				</section>
			</Card>

			<ConfirmDeleteDialog
				target={deleteTarget}
				deleting={deleting}
				onCancel={() => setDeleteTarget(null)}
				onConfirm={() => void handleConfirmDelete()}
			/>
		</div>
	);
}
