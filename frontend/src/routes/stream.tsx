import { createFileRoute } from "@tanstack/react-router";
import {
	ArrowDownToLine,
	Check,
	Copy,
	Eraser,
	Pause,
	Play,
	Radio,
	Search,
	Send,
	Terminal,
	Ticket,
} from "lucide-react";
import {
	type FormEvent,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { LogLevelBadge } from "../components/Badges";
import { InfoHint } from "../components/InfoHint";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "../components/ui/select";
import { formatTimestamp } from "../lib/format";
import { useTelemetry } from "../lib/telemetry-context";
import type { LogRecord, TelemetryEvent } from "../lib/types";

export const Route = createFileRoute("/stream")({
	component: StreamingLogsPage,
});

const MAX_BUFFER = 1000;
const STREAM_LEVELS = [
	"ALL",
	"FATAL",
	"ERROR",
	"WARN",
	"INFO",
	"DEBUG",
	"TRACE",
] as const;

export function StreamingLogsPage() {
	const { setInspectedLog, setTestLogDialogOpen } = useTelemetry();

	const [levelFilter, setLevelFilter] = useState("ALL");
	const [serviceFilter, setServiceFilter] = useState("");
	const [ticketFilter, setTicketFilter] = useState("");
	const [envFilter, setEnvFilter] = useState("");
	const [queryFilter, setQueryFilter] = useState("");

	const [appliedUrl, setAppliedUrl] = useState("/api/v1/stream?logs_only=true");
	const [paused, setPaused] = useState(false);
	const [followTail, setFollowTail] = useState(true);
	const [connState, setConnState] = useState<
		"connecting" | "live" | "paused" | "reconnecting"
	>("connecting");
	const [entries, setEntries] = useState<LogRecord[]>([]);
	const [ratePerSec, setRatePerSec] = useState(0);
	const [copiedCli, setCopiedCli] = useState(false);

	const levelId = useId();
	const serviceId = useId();
	const ticketId = useId();
	const envId = useId();
	const queryId = useId();
	const terminalRef = useRef<HTMLDivElement>(null);
	const seqRef = useRef(-1);
	const timestampsRef = useRef<number[]>([]);

	useEffect(() => {
		const timer = window.setInterval(() => {
			const cutoff = Date.now() - 1000;
			timestampsRef.current = timestampsRef.current.filter((t) => t >= cutoff);
			setRatePerSec(timestampsRef.current.length);
		}, 400);
		return () => window.clearInterval(timer);
	}, []);

	useEffect(() => {
		if (paused) {
			setConnState("paused");
			return;
		}
		setConnState("connecting");
		const source = new EventSource(appliedUrl);
		source.onopen = () => setConnState("live");
		source.onerror = () => setConnState("reconnecting");
		source.onmessage = (event) => {
			try {
				const parsed = JSON.parse(event.data) as TelemetryEvent;
				if (parsed.type !== "Log") {
					return;
				}
				const seq = seqRef.current;
				seqRef.current -= 1;
				timestampsRef.current.push(Date.now());
				const item: LogRecord = {
					id: seq,
					service: parsed.payload.service,
					level: parsed.payload.level,
					message: parsed.payload.message,
					metadata: parsed.payload.metadata,
					ticket_id: parsed.payload.ticket_id ?? null,
					trace_id: parsed.payload.trace_id ?? null,
					environment: parsed.payload.environment ?? null,
					host: parsed.payload.host ?? null,
					created_at: parsed.payload.timestamp,
				};
				setEntries((prev) => [...prev, item].slice(-MAX_BUFFER));
			} catch {
				// Abaikan frame yang tidak valid
			}
		};
		return () => source.close();
	}, [appliedUrl, paused]);

	useEffect(() => {
		if (!followTail || !terminalRef.current || entries.length === 0) {
			return;
		}
		terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
	}, [entries, followTail]);

	const handleApply = (e: FormEvent) => {
		e.preventDefault();
		const params = new URLSearchParams();
		params.set("logs_only", "true");
		if (levelFilter !== "ALL") {
			params.set("level", levelFilter);
		}
		if (serviceFilter.trim()) {
			params.set("service", serviceFilter.trim());
		}
		if (ticketFilter.trim()) {
			params.set("ticket_id", ticketFilter.trim());
		}
		if (envFilter.trim()) {
			params.set("environment", envFilter.trim());
		}
		if (queryFilter.trim()) {
			params.set("q", queryFilter.trim());
		}
		setEntries([]);
		setAppliedUrl(`/api/v1/stream?${params.toString()}`);
	};

	const statusVariant = useMemo(() => {
		if (connState === "live") {
			return "success";
		}
		if (connState === "paused") {
			return "outline";
		}
		return "warning";
	}, [connState]);

	const cliExample = `# Tail file log lokal atau server (otomatis deteksi rotasi file)\nkuzunoha tail /var/log/nginx/error.log --service edge-proxy --env prod --url ${typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:8080"}\n\n# Pipe stdout/stderr dari Docker container atau systemd journal\ndocker logs -f my-api 2>&1 | kuzunoha tail --service payments-api --env prod`;

	const handleCopyCli = async () => {
		try {
			await navigator.clipboard.writeText(cliExample);
			setCopiedCli(true);
			window.setTimeout(() => setCopiedCli(false), 1600);
		} catch {
			// Ignore clipboard block
		}
	};

	return (
		<div className="space-y-6">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
				<div>
					<h1 className="kz-page-title font-semibold tracking-tight text-foreground">
						Live Log Stream (SSE)
					</h1>
					<p className="mt-1 text-xs text-muted-foreground sm:text-sm">
						Tail log secara real-time dengan penyaringan di sisi server agar
						bandwidth tetap hemat saat trafik tinggi.
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<output aria-live="polite" className="inline-flex">
						<Badge variant={statusVariant} className="gap-1.5">
							<span
								className={`kz-live-dot ${connState === "live" ? "kz-live-dot--active" : ""}`}
								aria-hidden="true"
							/>
							{connState === "live"
								? "Streaming SSE"
								: connState === "paused"
									? "Dijeda"
									: "Menyambung"}
						</Badge>
					</output>
					<Badge variant="outline" className="font-mono kz-tabular">
						<Radio className="size-3" aria-hidden="true" />
						{ratePerSec} log/dtk
					</Badge>
					<Button
						type="button"
						size="sm"
						variant="outline"
						onClick={() => setTestLogDialogOpen(true)}
					>
						<Send aria-hidden="true" />
						Kirim Test Log
					</Button>
				</div>
			</div>

			<Card>
				<CardHeader className="pb-3">
					<div className="flex items-center gap-1.5">
						<CardTitle className="text-base">Filter Langganan Stream</CardTitle>
						<InfoHint
							label="Penjelasan filter server-side SSE"
							title="Server-Side Filtered SSE"
							description="Filter diterapkan langsung di backend sebelum frame dikirim ke browser, cocok saat memantau service spesifik atau mengejar satu Ticket ID di produksi."
						/>
					</div>
					<CardDescription>
						Endpoint SSE hanya mengirimkan frame yang lolos kriteria di bawah
						ini.
					</CardDescription>
				</CardHeader>
				<CardContent>
					<form
						onSubmit={handleApply}
						className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end"
					>
						<div className="space-y-1.5 lg:col-span-2">
							<Label htmlFor={levelId}>Severity</Label>
							<Select value={levelFilter} onValueChange={setLevelFilter}>
								<SelectTrigger id={levelId}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{STREAM_LEVELS.map((lvl) => (
										<SelectItem key={lvl} value={lvl}>
											{lvl}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						<div className="space-y-1.5 lg:col-span-2">
							<Label htmlFor={serviceId}>Service</Label>
							<Input
								id={serviceId}
								name="service"
								type="text"
								autoCorrect="off"
								autoCapitalize="none"
								spellCheck={false}
								value={serviceFilter}
								onChange={(e) => setServiceFilter(e.target.value)}
								placeholder="auth-api"
							/>
						</div>

						<div className="space-y-1.5 lg:col-span-3">
							<Label htmlFor={ticketId}>Ticket ID</Label>
							<Input
								id={ticketId}
								name="ticket_id"
								type="text"
								autoCorrect="off"
								autoCapitalize="none"
								spellCheck={false}
								value={ticketFilter}
								onChange={(e) => setTicketFilter(e.target.value)}
								placeholder="KZN-20261129-..."
								className="font-mono text-xs"
							/>
						</div>

						<div className="space-y-1.5 lg:col-span-2">
							<Label htmlFor={envId}>Environment</Label>
							<Input
								id={envId}
								name="environment"
								type="text"
								autoCorrect="off"
								autoCapitalize="none"
								spellCheck={false}
								value={envFilter}
								onChange={(e) => setEnvFilter(e.target.value)}
								placeholder="prod"
							/>
						</div>

						<div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
							<Label htmlFor={queryId}>Kata Kunci</Label>
							<div className="flex gap-2">
								<div className="relative flex-1">
									<Search
										className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
										aria-hidden="true"
									/>
									<Input
										id={queryId}
										name="q"
										type="search"
										autoCorrect="off"
										autoCapitalize="none"
										spellCheck={false}
										value={queryFilter}
										onChange={(e) => setQueryFilter(e.target.value)}
										placeholder="timeout, sql..."
										className="pl-9"
									/>
								</div>
								<Button type="submit">Terapkan</Button>
							</div>
						</div>
					</form>
				</CardContent>
			</Card>

			<Card className="overflow-hidden">
				<CardHeader className="flex flex-col gap-3 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
					<div>
						<CardTitle className="flex items-center gap-2 text-base">
							<Terminal
								className="size-4 text-muted-foreground"
								aria-hidden="true"
							/>
							Buffer Live Tail ({entries.length} / {MAX_BUFFER})
							<InfoHint
								label="Penjelasan ring buffer live tail"
								title="Ring Buffer 1000 Baris"
								description="Browser menyimpan 1000 baris live tail terbaru di memori agar tetap ringan. Membersihkan buffer tidak menghapus log permanen yang sudah masuk ke SQLite."
							/>
						</CardTitle>
						<CardDescription className="mt-0.5 truncate font-mono text-[11px]">
							{appliedUrl}
						</CardDescription>
					</div>
					<CardAction className="flex flex-wrap items-center gap-2">
						<Button
							type="button"
							size="sm"
							variant={followTail ? "default" : "outline"}
							onClick={() => setFollowTail((prev) => !prev)}
						>
							<ArrowDownToLine aria-hidden="true" />
							{followTail ? "Mengikuti Tail" : "Ikuti Tail"}
						</Button>
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => setPaused((prev) => !prev)}
						>
							{paused ? (
								<>
									<Play aria-hidden="true" />
									Lanjutkan
								</>
							) : (
								<>
									<Pause aria-hidden="true" />
									Jeda
								</>
							)}
						</Button>
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => setEntries([])}
						>
							<Eraser aria-hidden="true" />
							Bersihkan
						</Button>
					</CardAction>
				</CardHeader>

				<div
					ref={terminalRef}
					// biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable live tail container must be keyboard focusable
					tabIndex={0}
					onScroll={(e) => {
						const el = e.currentTarget;
						const atBottom =
							el.scrollHeight - el.scrollTop - el.clientHeight < 28;
						if (!atBottom && followTail) {
							setFollowTail(false);
						}
					}}
					className="max-h-[58dvh] min-h-72 overflow-y-auto bg-background/70 font-mono text-xs"
				>
					{entries.length === 0 ? (
						<div className="flex h-64 flex-col items-center justify-center gap-2.5 p-6 text-center text-muted-foreground">
							<Terminal className="size-6 opacity-50" aria-hidden="true" />
							<p className="font-sans text-sm font-medium text-foreground">
								Menunggu log masuk yang sesuai filter...
							</p>
							<p className="max-w-md font-sans text-xs leading-relaxed">
								Alirkan log langsung dari file atau container via CLI{" "}
								<code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
									kuzunoha tail /var/log/app.log --service api
								</code>{" "}
								atau klik tombol <strong>Kirim Test Log</strong> untuk menguji
								instan.
							</p>
						</div>
					) : (
						<ul className="m-0 divide-y divide-border/60 list-none p-0">
							{entries.map((log) => (
								<li
									key={log.id}
									className="px-3 py-2 transition-colors hover:bg-muted/40"
								>
									<button
										type="button"
										onClick={() => setInspectedLog(log)}
										className="flex w-full cursor-pointer flex-col gap-1.5 text-left sm:flex-row sm:items-center sm:gap-3"
									>
										<span className="shrink-0 text-[11px] text-muted-foreground kz-tabular">
											{formatTimestamp(log.created_at)}
										</span>
										<span className="flex shrink-0 flex-wrap items-center gap-1.5">
											<LogLevelBadge level={log.level} />
											<span className="whitespace-nowrap rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[11px]">
												{log.service}
											</span>
											{log.ticket_id ? (
												<Badge
													variant="warning"
													className="whitespace-nowrap text-[10px]"
												>
													<Ticket aria-hidden="true" />
													{log.ticket_id}
												</Badge>
											) : null}
											{log.environment ? (
												<span className="text-[11px] text-muted-foreground">
													[{log.environment}]
												</span>
											) : null}
										</span>
										<span className="min-w-0 flex-1 break-words font-sans text-xs text-foreground">
											{log.message}
										</span>
									</button>
								</li>
							))}
						</ul>
					)}
				</div>
			</Card>

			<details className="rounded-lg border border-border bg-card/60 px-4 py-3 text-xs text-muted-foreground">
				<summary className="cursor-pointer font-medium text-foreground">
					Panduan Cepat CLI Log Shipper (
					<code className="font-mono">kuzunoha tail</code>)
				</summary>
				<div className="mt-3 space-y-2">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<span>
							Otomatis membaca <code className="font-mono">INGEST_API_KEY</code>{" "}
							dari file <code className="font-mono">.env</code> lokal dan
							mengirim tiap baris ke server.
						</span>
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => void handleCopyCli()}
						>
							{copiedCli ? (
								<>
									<Check aria-hidden="true" />
									Tersalin
								</>
							) : (
								<>
									<Copy aria-hidden="true" />
									Salin Contoh CLI
								</>
							)}
						</Button>
					</div>
					<pre className="overflow-x-auto rounded-md border border-border bg-muted/50 p-3 font-mono text-[11px] text-foreground">
						{cliExample}
					</pre>
				</div>
			</details>
		</div>
	);
}
