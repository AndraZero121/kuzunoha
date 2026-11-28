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
import { MonitorCard } from "../components/MonitorCard";
import { TelemetryCharts } from "../components/TelemetryCharts";
import { Button } from "../components/ui/button";
import {
	Card,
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
			.filter((v): v is number => typeof v === "number");
		const avgLatency =
			latencies.length > 0
				? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
				: null;

		const sslAlerts = monitors.filter(
			(m) =>
				m.latest_check?.ssl_days_remaining !== null &&
				m.latest_check?.ssl_days_remaining !== undefined &&
				m.latest_check.ssl_days_remaining <= 14,
		).length;

		const errorCount = (levelCounts.ERROR ?? 0) + (levelCounts.FATAL ?? 0);

		return {
			totalMonitors: monitors.length,
			activeCount: activeMonitors.length,
			upCount,
			downCount,
			avgLatency,
			sslAlerts,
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
						`${monitor.name} responded HTTP ${res.payload.status} in ${res.payload.latency_ms}ms`,
						"Check Passed",
					);
				} else {
					notify.error(
						`${monitor.name}: ${res.payload.error ?? `HTTP ${res.payload.status}`}`,
						"Check Failed",
					);
				}
			}
		} catch (err) {
			handleApiError(err, "Immediate Check Failed");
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
				`${updated.name} is now ${updated.active ? "active" : "paused"}`,
				"Monitor Updated",
			);
		} catch (err) {
			handleApiError(err, "Update Monitor Failed");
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
			notify.success(`Deleted ${deleteTarget.name}`, "Monitor Removed");
			setDeleteTarget(null);
		} catch (err) {
			handleApiError(err, "Delete Monitor Failed");
		} finally {
			setDeleting(false);
		}
	};

	return (
		<div className="space-y-6">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
				<div>
					<h1 className="kz-page-title font-semibold tracking-tight text-foreground">
						Telemetry Overview
					</h1>
					<p className="mt-1 text-xs text-muted-foreground sm:text-sm">
						Real-time endpoint latency, SSL validity, and live log throughput.
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button variant="outline" size="sm" asChild>
						<Link to="/monitors">
							Manage Monitors
							<ArrowUpRight aria-hidden="true" />
						</Link>
					</Button>
					<Button variant="outline" size="sm" asChild>
						<Link to="/logs">
							Explore Logs
							<ArrowUpRight aria-hidden="true" />
						</Link>
					</Button>
				</div>
			</div>

			{/* Architectural Metric Strip (responsive 2x2 on mobile/tablet, 4x1 on desktop) */}
			<section aria-label="Key telemetry metrics">
				<Card className="overflow-hidden">
					<div className="grid grid-cols-2 lg:grid-cols-4">
						<div className="flex items-start justify-between border-r border-b border-border p-3.5 sm:p-4 lg:border-b-0">
							<div className="min-w-0">
								<div className="text-xs font-medium text-muted-foreground">
									Availability
								</div>
								<div className="mt-1.5 font-mono text-xl font-bold sm:text-2xl kz-tabular">
									{stats.upCount}/{stats.activeCount}
								</div>
								<div className="mt-1 text-[11px] text-muted-foreground sm:text-xs">
									{stats.downCount > 0 ? (
										<span className="font-medium text-[var(--down)]">
											{stats.downCount} down right now
										</span>
									) : (
										<span>{stats.totalMonitors} targets</span>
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
								<div className="text-xs font-medium text-muted-foreground">
									Avg Response
								</div>
								<div className="mt-1.5 font-mono text-xl font-bold sm:text-2xl kz-tabular">
									{stats.avgLatency !== null ? `${stats.avgLatency}ms` : "—"}
								</div>
								<div className="mt-1 text-[11px] text-muted-foreground sm:text-xs">
									latest probe
								</div>
							</div>
							<Gauge
								className="size-4 shrink-0 text-[var(--chart-1)]"
								aria-hidden="true"
							/>
						</div>

						<div className="flex items-start justify-between border-r border-border p-3.5 sm:p-4">
							<div className="min-w-0">
								<div className="text-xs font-medium text-muted-foreground">
									Stored Logs
								</div>
								<div className="mt-1.5 font-mono text-xl font-bold sm:text-2xl kz-tabular">
									{totalLogs.toLocaleString()}
								</div>
								<div className="mt-1 text-[11px] text-muted-foreground sm:text-xs">
									{stats.errorCount > 0 ? (
										<span className="inline-flex items-center gap-1 font-medium text-[var(--down)] kz-tabular">
											<AlertTriangle className="size-3" aria-hidden="true" />
											{stats.errorCount} error/fatal
										</span>
									) : (
										<span>0 errors logged</span>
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
								<div className="text-xs font-medium text-muted-foreground">
									SSL Alerts
								</div>
								<div className="mt-1.5 font-mono text-xl font-bold sm:text-2xl kz-tabular">
									{stats.sslAlerts}
								</div>
								<div className="mt-1 text-[11px] text-muted-foreground sm:text-xs">
									{stats.sslAlerts > 0 ? (
										<span className="font-medium text-[var(--warn)]">
											expiring &le;14d
										</span>
									) : (
										<span>healthy (&le;14d)</span>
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
					<h2 className="text-base font-semibold tracking-tight text-foreground">
						Monitored Endpoints
					</h2>
					<span className="text-xs text-muted-foreground">
						30s background poll · Instant Check supported
					</span>
				</div>

				{loading ? (
					<Card className="p-8 text-center text-sm text-muted-foreground">
						Loading telemetry monitors...
					</Card>
				) : monitors.length === 0 ? (
					<Card className="p-8 text-center">
						<p className="text-sm text-muted-foreground">
							No monitors configured yet.
						</p>
						<Button size="sm" className="mt-3" asChild>
							<Link to="/monitors">Add Your First Monitor</Link>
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
					<CardTitle id={logTableTitleId} className="text-base">
						Live Telemetry Log Feed
					</CardTitle>
					<CardDescription>
						Streaming incoming events in real time. Click any row to inspect
						structured JSON metadata.
					</CardDescription>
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

					<div className="relative w-full md:w-64">
						<label htmlFor={searchId} className="sr-only">
							Filter live logs
						</label>
						<Search
							className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
							aria-hidden="true"
						/>
						<Input
							id={searchId}
							type="search"
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
							placeholder="Filter service or message..."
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
							Recent and live incoming telemetry log entries
						</caption>
						<thead>
							<tr>
								<th scope="col">Time</th>
								<th scope="col">Level</th>
								<th scope="col">Service</th>
								<th scope="col">Message</th>
							</tr>
						</thead>
						<tbody>
							{filteredLogs.length === 0 ? (
								<tr>
									<td
										colSpan={4}
										className="py-8 text-center text-sm text-muted-foreground"
									>
										No logs match the current filter. Click &ldquo;Test
										Log&rdquo; to ingest one live.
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
												data-label="Time"
												className="font-mono text-xs font-normal whitespace-nowrap text-muted-foreground kz-tabular"
												title={formatTimestamp(log.created_at)}
											>
												{formatRelativeTime(log.created_at)}
											</th>
											<td data-label="Level">
												<LogLevelBadge level={log.level} />
											</td>
											<td data-label="Service">
												<span className="rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-xs">
													{log.service}
												</span>
											</td>
											<td
												data-label="Message"
												className="max-w-full break-words text-sm sm:max-w-xl sm:truncate"
											>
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
