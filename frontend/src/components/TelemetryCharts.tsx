import { Activity, BarChart3 } from "lucide-react";
import { useMemo, useState } from "react";
import {
	Area,
	AreaChart,
	Bar,
	BarChart,
	CartesianGrid,
	XAxis,
	YAxis,
} from "recharts";
import { formatTimestamp } from "../lib/format";
import { useTelemetry } from "../lib/telemetry-context";
import { InfoHint } from "./InfoHint";
import { Badge } from "./ui/badge";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "./ui/card";
import {
	type ChartConfig,
	ChartContainer,
	ChartTooltip,
	ChartTooltipContent,
} from "./ui/chart";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "./ui/select";

const latencyChartConfig: ChartConfig = {
	latencyMs: {
		label: "Latensi",
		color: "var(--chart-1)",
	},
};

const logVolumeConfig: ChartConfig = {
	info: {
		label: "Info / Debug",
		color: "var(--chart-1)",
	},
	warn: {
		label: "Warn",
		color: "var(--chart-3)",
	},
	error: {
		label: "Error / Fatal",
		color: "var(--chart-5)",
	},
};

const shortTimeFmt = new Intl.DateTimeFormat("id-ID", {
	hour: "2-digit",
	minute: "2-digit",
	second: "2-digit",
});

function formatShortTime(iso: string): string {
	const d = new Date(iso);
	return Number.isNaN(d.getTime()) ? iso : shortTimeFmt.format(d);
}

interface LatencyPoint {
	id: string;
	timeLabel: string;
	fullTime: string;
	monitorName: string;
	latencyMs: number;
	statusCode: number;
	isUp: boolean;
}

interface DotRenderProps {
	cx?: number;
	cy?: number;
	payload?: LatencyPoint;
}

function LatencyStatusDot({ cx, cy, payload }: DotRenderProps) {
	if (typeof cx !== "number" || typeof cy !== "number" || !payload) {
		return null;
	}
	return (
		<circle
			cx={cx}
			cy={cy}
			r={payload.isUp ? 2.5 : 4.5}
			fill={payload.isUp ? "var(--chart-1)" : "var(--down)"}
			stroke="var(--card)"
			strokeWidth={1.5}
		/>
	);
}

export function TelemetryCharts() {
	const { monitors, logs, levelCounts } = useTelemetry();
	const [selectedMonitor, setSelectedMonitor] = useState<string>("all");

	const latencySeries = useMemo<LatencyPoint[]>(() => {
		const targetMonitors =
			selectedMonitor === "all"
				? monitors
				: monitors.filter((m) => String(m.id) === selectedMonitor);

		const flattened: Array<LatencyPoint & { epoch: number }> = [];
		for (const monitor of targetMonitors) {
			for (const check of monitor.recent_checks) {
				const ts = new Date(check.checked_at).getTime();
				flattened.push({
					id: `${monitor.id}-${check.id}`,
					epoch: Number.isNaN(ts) ? 0 : ts,
					timeLabel: formatShortTime(check.checked_at),
					fullTime: formatTimestamp(check.checked_at),
					monitorName: monitor.name,
					latencyMs: check.latency_ms,
					statusCode: check.status_code,
					isUp: check.is_up,
				});
			}
		}

		flattened.sort((a, b) => a.epoch - b.epoch);
		return flattened.slice(-36);
	}, [monitors, selectedMonitor]);

	const latencyStats = useMemo(() => {
		if (latencySeries.length === 0) {
			return {
				latest: null,
				avg: null,
				p95: null,
				peak: null,
				upPct: null,
			};
		}
		const latest = latencySeries[latencySeries.length - 1]?.latencyMs ?? null;
		const sum = latencySeries.reduce((acc, p) => acc + p.latencyMs, 0);
		const avg = Math.round(sum / latencySeries.length);
		const sorted = [...latencySeries]
			.map((p) => p.latencyMs)
			.sort((a, b) => a - b);
		const p95Idx = Math.min(
			sorted.length - 1,
			Math.floor(sorted.length * 0.95),
		);
		const p95 = sorted[p95Idx] ?? null;
		const peak = sorted[sorted.length - 1] ?? null;
		const upCount = latencySeries.filter((p) => p.isUp).length;
		const upPct = Math.round((upCount / latencySeries.length) * 100);
		return { latest, avg, p95, peak, upPct };
	}, [latencySeries]);

	const logBuckets = useMemo(() => {
		const bucketCount = 8;
		const now = Date.now();
		const timestamps = logs
			.map((l) => new Date(l.created_at).getTime())
			.filter((t) => !Number.isNaN(t));

		const minTs =
			timestamps.length > 0 ? Math.min(...timestamps) : now - 8 * 60_000;
		const maxTs = Math.max(
			now,
			timestamps.length > 0 ? Math.max(...timestamps) : now,
		);
		const span = Math.max(maxTs - minTs, 8 * 10_000);
		const step = span / bucketCount;

		const buckets = Array.from({ length: bucketCount }, (_, idx) => {
			const bucketEnd = minTs + step * (idx + 1);
			return {
				slot:
					idx === bucketCount - 1
						? "Kini"
						: shortTimeFmt.format(new Date(bucketEnd)),
				info: 0,
				warn: 0,
				error: 0,
			};
		});

		for (const log of logs) {
			const ts = new Date(log.created_at).getTime();
			const idx = Number.isNaN(ts)
				? bucketCount - 1
				: Math.min(
						bucketCount - 1,
						Math.max(0, Math.floor((ts - minTs) / step)),
					);
			const lvl = log.level.toUpperCase();
			if (lvl === "ERROR" || lvl === "FATAL") {
				buckets[idx].error += 1;
			} else if (lvl === "WARN" || lvl === "WARNING") {
				buckets[idx].warn += 1;
			} else {
				buckets[idx].info += 1;
			}
		}

		return buckets;
	}, [logs]);

	const severityTotals = useMemo(() => {
		const error = (levelCounts.ERROR ?? 0) + (levelCounts.FATAL ?? 0);
		const warn = (levelCounts.WARN ?? 0) + (levelCounts.WARNING ?? 0);
		const info =
			(levelCounts.INFO ?? 0) +
			(levelCounts.DEBUG ?? 0) +
			(levelCounts.TRACE ?? 0);
		return { info, warn, error };
	}, [levelCounts]);

	return (
		<section
			aria-label="Grafik telemetri real-time"
			className="grid grid-cols-1 gap-4 lg:grid-cols-12"
		>
			<Card className="lg:col-span-7">
				<CardHeader className="flex flex-col gap-3 border-b border-border/70 pb-3 sm:flex-row sm:items-start sm:justify-between">
					<div className="space-y-1">
						<div className="flex items-center gap-2">
							<Activity
								className="size-4 shrink-0 text-[var(--chart-1)]"
								aria-hidden="true"
							/>
							<CardTitle className="text-sm">Latensi Probe Real-Time</CardTitle>
							<InfoHint
								label="Penjelasan grafik latensi probe"
								title="Grafik Latensi HTTP/TLS"
								description="Menampilkan tren waktu respons (ms) dari 36 sampel probe terbaru. Titik merah menandakan probe gagal atau timeout, sedangkan lonjakan tajam menandakan bottleneck upstream."
							/>
						</div>
						<CardDescription>
							Respons HTTP per interval cek 30 detik (titik merah = probe gagal)
						</CardDescription>
					</div>
					<Select value={selectedMonitor} onValueChange={setSelectedMonitor}>
						<SelectTrigger
							aria-label="Pilih target monitor untuk grafik latensi"
							className="w-full sm:w-48"
						>
							<SelectValue placeholder="Semua Monitor" />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">Semua Monitor</SelectItem>
							{monitors.map((m) => (
								<SelectItem key={m.id} value={String(m.id)}>
									{m.name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</CardHeader>

				<CardContent className="pt-4">
					<div className="mb-4 grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs sm:grid-cols-5">
						<div>
							<span className="text-muted-foreground">Terakhir</span>
							<div className="mt-0.5 font-mono font-semibold kz-tabular">
								{latencyStats.latest !== null
									? `${latencyStats.latest} ms`
									: "—"}
							</div>
						</div>
						<div>
							<span className="text-muted-foreground">Rata-rata</span>
							<div className="mt-0.5 font-mono font-semibold kz-tabular">
								{latencyStats.avg !== null ? `${latencyStats.avg} ms` : "—"}
							</div>
						</div>
						<div>
							<span className="text-muted-foreground">P95</span>
							<div className="mt-0.5 font-mono font-semibold kz-tabular">
								{latencyStats.p95 !== null ? `${latencyStats.p95} ms` : "—"}
							</div>
						</div>
						<div>
							<span className="text-muted-foreground">Puncak</span>
							<div className="mt-0.5 font-mono font-semibold kz-tabular">
								{latencyStats.peak !== null ? `${latencyStats.peak} ms` : "—"}
							</div>
						</div>
						<div>
							<span className="text-muted-foreground">Sukses Window</span>
							<div className="mt-0.5 font-mono font-semibold kz-tabular">
								{latencyStats.upPct !== null ? `${latencyStats.upPct}%` : "—"}
							</div>
						</div>
					</div>

					{latencySeries.length === 0 ? (
						<div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
							Menunggu sampel probe. Klik tombol &ldquo;Cek&rdquo; pada kartu
							monitor atau tunggu siklus polling 30 detik berikutnya.
						</div>
					) : (
						<ChartContainer
							config={latencyChartConfig}
							className="h-56 w-full aspect-auto"
						>
							<AreaChart
								data={latencySeries}
								margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
							>
								<defs>
									<linearGradient
										id="kzLatencyFill"
										x1="0"
										y1="0"
										x2="0"
										y2="1"
									>
										<stop
											offset="5%"
											stopColor="var(--chart-1)"
											stopOpacity={0.28}
										/>
										<stop
											offset="95%"
											stopColor="var(--chart-1)"
											stopOpacity={0.02}
										/>
									</linearGradient>
								</defs>
								<CartesianGrid vertical={false} strokeDasharray="3 3" />
								<XAxis
									dataKey="timeLabel"
									tickLine={false}
									axisLine={false}
									tickMargin={8}
									minTickGap={28}
								/>
								<YAxis
									tickLine={false}
									axisLine={false}
									tickMargin={6}
									unit="ms"
									width={52}
								/>
								<ChartTooltip
									content={
										<ChartTooltipContent
											indicator="line"
											labelFormatter={(_label, payload) => {
												const row = payload[0]?.payload as
													| LatencyPoint
													| undefined;
												if (!row) {
													return "";
												}
												return `${row.monitorName} · ${row.isUp ? "UP" : "DOWN"} · HTTP ${row.statusCode || "ERR"} (${row.fullTime})`;
											}}
											valueFormatter={(val) => `${String(val)} ms`}
										/>
									}
								/>
								<Area
									type="monotone"
									dataKey="latencyMs"
									stroke="var(--chart-1)"
									strokeWidth={2}
									fill="url(#kzLatencyFill)"
									dot={<LatencyStatusDot />}
									activeDot={{ r: 5 }}
									isAnimationActive={false}
								/>
							</AreaChart>
						</ChartContainer>
					)}
				</CardContent>
			</Card>

			<Card className="lg:col-span-5">
				<CardHeader className="border-b border-border/70 pb-3">
					<div className="flex items-center gap-2">
						<BarChart3
							className="size-4 text-[var(--chart-2)]"
							aria-hidden="true"
						/>
						<CardTitle className="text-sm">Distribusi Throughput Log</CardTitle>
						<InfoHint
							label="Penjelasan grafik throughput log"
							title="Volume & Severity Log Live"
							description="Mengelompokkan event log ke dalam 8 jendela waktu berjalan menurut tingkat keparahan. Diperbarui otomatis via SSE dan SQLite."
						/>
					</div>
					<CardDescription>
						Kepadatan log berdasarkan level keparahan (INFO, WARN, ERROR/FATAL)
					</CardDescription>
					<CardAction>
						<Badge
							variant="outline"
							className="font-mono leading-none kz-tabular"
						>
							{logs.length} di memori
						</Badge>
					</CardAction>
				</CardHeader>

				<CardContent className="pt-4">
					<div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
						<Badge
							variant="outline"
							className="gap-1.5 leading-none kz-tabular"
						>
							<span
								className="size-2 rounded-full bg-[var(--chart-1)]"
								aria-hidden="true"
							/>
							<span>INFO/DBG</span>
							<span className="font-mono">{severityTotals.info}</span>
						</Badge>
						<Badge
							variant="warning"
							className="gap-1.5 leading-none kz-tabular"
						>
							<span
								className="size-2 rounded-full bg-[var(--chart-3)]"
								aria-hidden="true"
							/>
							<span>WARN</span>
							<span className="font-mono">{severityTotals.warn}</span>
						</Badge>
						<Badge
							variant="destructive"
							className="gap-1.5 leading-none kz-tabular"
						>
							<span
								className="size-2 rounded-full bg-[var(--chart-5)]"
								aria-hidden="true"
							/>
							<span>ERROR/FATAL</span>
							<span className="font-mono">{severityTotals.error}</span>
						</Badge>
					</div>

					<ChartContainer
						config={logVolumeConfig}
						className="h-56 w-full aspect-auto"
					>
						<BarChart
							data={logBuckets}
							margin={{ top: 8, right: 6, left: -18, bottom: 0 }}
						>
							<CartesianGrid vertical={false} strokeDasharray="3 3" />
							<XAxis
								dataKey="slot"
								tickLine={false}
								axisLine={false}
								tickMargin={8}
								minTickGap={16}
							/>
							<YAxis
								allowDecimals={false}
								tickLine={false}
								axisLine={false}
								tickMargin={6}
							/>
							<ChartTooltip content={<ChartTooltipContent />} />
							<Bar
								dataKey="info"
								stackId="logs"
								fill="var(--chart-1)"
								radius={[0, 0, 2, 2]}
								isAnimationActive={false}
							/>
							<Bar
								dataKey="warn"
								stackId="logs"
								fill="var(--chart-3)"
								isAnimationActive={false}
							/>
							<Bar
								dataKey="error"
								stackId="logs"
								fill="var(--chart-5)"
								radius={[3, 3, 0, 0]}
								isAnimationActive={false}
							/>
						</BarChart>
					</ChartContainer>
				</CardContent>
			</Card>
		</section>
	);
}
