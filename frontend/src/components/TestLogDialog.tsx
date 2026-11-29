import { CheckCircle2, KeyRound, RefreshCw, Send } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { ApiError, sendIngestLog } from "../lib/api";
import { useTelemetry } from "../lib/telemetry-context";
import { notify } from "../lib/toast";
import { InfoHint } from "./InfoHint";
import { InlineAlert } from "./InlineAlert";
import { NativeDialog } from "./NativeDialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "./ui/select";
import { Textarea } from "./ui/textarea";

const PRESET_TEMPLATES = [
	{
		label: "INFO Sukses",
		service: "checkout-api",
		level: "INFO",
		message: "Webhook pembayaran berhasil diproses",
		metadata: '{\n  "region": "ap-southeast-1",\n  "duration_ms": 84\n}',
	},
	{
		label: "WARN Latensi",
		service: "cache-proxy",
		level: "WARN",
		message: "Cache miss spike melewati ambang batas 85%",
		metadata: '{\n  "hit_rate": 0.62,\n  "node": "edge-jkt-01"\n}',
	},
	{
		label: "ERROR Tiket",
		service: "auth-gateway",
		level: "ERROR",
		message: "Koneksi Redis session pool timeout setelah 3000ms",
		metadata: '{\n  "retry_attempt": 3,\n  "timeout_ms": 3000\n}',
	},
	{
		label: "FATAL Kritis",
		service: "payment-worker",
		level: "FATAL",
		message: "Database primary gagal merespons health probe",
		metadata: '{\n  "cluster": "db-prod-01",\n  "err": "ECONNREFUSED"\n}',
	},
] as const;

export function TestLogDialog() {
	const {
		apiKey,
		apiKeyMode,
		apiKeySource,
		apiKeyMasked,
		envHasKey,
		syncEnvKey,
		testLogDialogOpen,
		setTestLogDialogOpen,
		setApiKeyDialogOpen,
		streamPaused,
		refreshLogs,
	} = useTelemetry();

	const [service, setService] = useState("checkout-api");
	const [level, setLevel] = useState("INFO");
	const [message, setMessage] = useState(
		"Webhook pembayaran berhasil diproses",
	);
	const [ticketId, setTicketId] = useState("");
	const [traceId, setTraceId] = useState("");
	const [environment, setEnvironment] = useState("prod");
	const [metadataRaw, setMetadataRaw] = useState(
		'{\n  "region": "ap-southeast-1",\n  "duration_ms": 84\n}',
	);
	const [submitting, setSubmitting] = useState(false);
	const [syncingKey, setSyncingKey] = useState(false);
	const [inlineError, setInlineError] = useState<{
		title: string;
		message: string;
		isAuth: boolean;
	} | null>(null);

	const serviceId = useId();
	const levelId = useId();
	const messageId = useId();
	const ticketIdField = useId();
	const traceIdField = useId();
	const envId = useId();
	const metadataId = useId();
	const metadataHintId = useId();

	useEffect(() => {
		if (testLogDialogOpen) {
			setInlineError(null);
		}
	}, [testLogDialogOpen]);

	const handleSyncFromEnv = async () => {
		setSyncingKey(true);
		const ok = await syncEnvKey();
		setSyncingKey(false);
		if (ok) {
			setInlineError(null);
		} else {
			setInlineError({
				title: "Gagal Sinkronisasi .env",
				message:
					"DASHBOARD_SYNC_ENV_KEY dinonaktifkan atau INGEST_API_KEY tidak tersedia dari server. Masukkan API Key secara manual.",
				isAuth: true,
			});
		}
	};

	const applyPreset = (preset: (typeof PRESET_TEMPLATES)[number]) => {
		setService(preset.service);
		setLevel(preset.level);
		setMessage(preset.message);
		setMetadataRaw(preset.metadata);
		setInlineError(null);
	};

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();
		setInlineError(null);

		if (!service.trim() || !message.trim()) {
			setInlineError({
				title: "Data Belum Lengkap",
				message: "Nama service dan pesan log wajib diisi sebelum mengirim.",
				isAuth: false,
			});
			return;
		}

		let parsedMetadata: unknown;
		if (metadataRaw.trim()) {
			try {
				parsedMetadata = JSON.parse(metadataRaw);
			} catch (jsonErr) {
				setInlineError({
					title: "Format JSON Metadata Salah",
					message:
						jsonErr instanceof Error
							? `Periksa sintaks JSON Anda: ${jsonErr.message}`
							: 'Metadata harus berupa JSON valid (contoh: {"latency_ms": 42}).',
					isAuth: false,
				});
				return;
			}
		}

		if (!apiKey.trim()) {
			setInlineError({
				title: "INGEST_API_KEY Belum Terpasang",
				message:
					"UI belum memiliki kunci otentikasi untuk mengirim log ke POST /api/v1/ingest.",
				isAuth: true,
			});
			return;
		}

		setSubmitting(true);
		try {
			const res = await sendIngestLog(apiKey, {
				service: service.trim(),
				level,
				message: message.trim(),
				metadata: parsedMetadata,
				ticket_id: ticketId.trim() || undefined,
				trace_id: traceId.trim() || undefined,
				environment: environment.trim() || undefined,
			});
			const ticketNote = res.ticket_id
				? ` · Tiket dibuat: ${res.ticket_id}`
				: "";
			setTestLogDialogOpen(false);
			if (streamPaused) {
				void refreshLogs();
			}
			notify.success(
				`Log ${level} dari ${service.trim()} diterima${ticketNote}`,
				"Log Terkirim (202)",
			);
		} catch (err) {
			if (err instanceof ApiError) {
				setInlineError({
					title:
						err.status === 401
							? "Kunci API Ditolak (401)"
							: `Gagal Mengirim (${err.status})`,
					message: err.message,
					isAuth: err.status === 401,
				});
			} else {
				setInlineError({
					title: "Koneksi Jaringan Gagal",
					message:
						err instanceof Error
							? err.message
							: "Tidak dapat terhubung ke endpoint /api/v1/ingest.",
					isAuth: false,
				});
			}
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<NativeDialog
			open={testLogDialogOpen}
			onClose={() => setTestLogDialogOpen(false)}
			title="Kirim Test Log Telemetri"
			subtitle="Mengirim event simulasi ke POST /api/v1/ingest dan menyiarkannya langsung ke dashboard & Discord/Tiket."
		>
			<form onSubmit={handleSubmit} className="space-y-4">
				{/* Connection & Quick Preset Status Bar */}
				<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
					<div className="flex items-center gap-2">
						{apiKey ? (
							<Badge variant="success" className="gap-1 font-mono text-[11px]">
								<CheckCircle2 className="size-3" aria-hidden="true" />
								{apiKeyMode === "env"
									? `Terhubung (${apiKeySource})`
									: "Manual Key"}
							</Badge>
						) : (
							<Badge variant="warning" className="gap-1 font-mono text-[11px]">
								<KeyRound className="size-3" aria-hidden="true" />
								API Key Kosong
							</Badge>
						)}
						{apiKeyMasked ? (
							<span className="font-mono text-[11px] text-muted-foreground">
								{apiKeyMasked}
							</span>
						) : null}
					</div>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="h-7 px-2 text-xs"
						onClick={() => {
							setTestLogDialogOpen(false);
							setApiKeyDialogOpen(true);
						}}
					>
						<KeyRound aria-hidden="true" />
						Atur API Key
					</Button>
				</div>

				{inlineError ? (
					<InlineAlert
						variant="error"
						title={inlineError.title}
						message={inlineError.message}
						action={
							inlineError.isAuth ? (
								<div className="flex flex-wrap gap-1.5">
									{envHasKey ? (
										<Button
											type="button"
											size="sm"
											variant="outline"
											disabled={syncingKey}
											onClick={() => void handleSyncFromEnv()}
										>
											<RefreshCw
												className={syncingKey ? "animate-spin" : ""}
												aria-hidden="true"
											/>
											Sinkronkan .env
										</Button>
									) : null}
									<Button
										type="button"
										size="sm"
										variant="secondary"
										onClick={() => {
											setTestLogDialogOpen(false);
											setApiKeyDialogOpen(true);
										}}
									>
										Input Manual
									</Button>
								</div>
							) : undefined
						}
					/>
				) : null}

				{/* Quick Scenario Presets */}
				<div className="space-y-1.5">
					<div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
						<span>Preset Cepat Simulasi</span>
						<InfoHint
							label="Info tentang preset simulasi log"
							title="Template Uji Cepat"
							description="Pilih ERROR atau FATAL untuk menguji pembuatan Ticket ID otomatis (KZN-...) dan memicu alert Discord jika webhook aktif."
						/>
					</div>
					<div className="flex flex-wrap gap-1.5">
						{PRESET_TEMPLATES.map((p) => (
							<button
								key={p.label}
								type="button"
								onClick={() => applyPreset(p)}
								className="cursor-pointer rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
							>
								{p.label}
							</button>
						))}
					</div>
				</div>

				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div className="space-y-1.5">
						<Label htmlFor={serviceId}>Nama Service</Label>
						<Input
							id={serviceId}
							name="service"
							type="text"
							required
							autoCorrect="off"
							autoCapitalize="none"
							spellCheck={false}
							value={service}
							onChange={(e) => {
								setService(e.target.value);
								setInlineError(null);
							}}
							placeholder="auth-api"
						/>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor={levelId}>Level Severity</Label>
						<Select
							value={level}
							onValueChange={(v) => {
								setLevel(v);
								setInlineError(null);
							}}
						>
							<SelectTrigger id={levelId}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="TRACE">TRACE (Diagnostik halus)</SelectItem>
								<SelectItem value="DEBUG">DEBUG (Pengembangan)</SelectItem>
								<SelectItem value="INFO">INFO (Operasional normal)</SelectItem>
								<SelectItem value="WARN">WARN (Perlu perhatian)</SelectItem>
								<SelectItem value="ERROR">ERROR (Auto Ticket ID)</SelectItem>
								<SelectItem value="FATAL">FATAL (Kritis + Tiket)</SelectItem>
							</SelectContent>
						</Select>
					</div>
				</div>

				<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
					<div className="space-y-1.5">
						<div className="flex items-center gap-1">
							<Label htmlFor={ticketIdField}>Ticket ID (opsional)</Label>
							<InfoHint
								label="Penjelasan field Ticket ID"
								title="Korelasi Tiket Insiden"
								description="Kosongkan untuk auto-generate KZN-YYYYMMDD-XXXXXX saat level ERROR atau FATAL. Mengisi ID yang sama akan menambah hit_count tiket tersebut."
							/>
						</div>
						<Input
							id={ticketIdField}
							name="ticket_id"
							type="text"
							autoCorrect="off"
							autoCapitalize="none"
							spellCheck={false}
							value={ticketId}
							onChange={(e) => setTicketId(e.target.value)}
							placeholder="Otomatis jika ERROR"
							className="font-mono text-xs"
						/>
					</div>
					<div className="space-y-1.5">
						<div className="flex items-center gap-1">
							<Label htmlFor={traceIdField}>Trace ID (opsional)</Label>
							<InfoHint
								label="Penjelasan field Trace ID"
								title="Distributed Tracing"
								description="ID request untuk melacak alur satu permintaan melintasi beberapa microservice."
							/>
						</div>
						<Input
							id={traceIdField}
							name="trace_id"
							type="text"
							autoCorrect="off"
							autoCapitalize="none"
							spellCheck={false}
							value={traceId}
							onChange={(e) => setTraceId(e.target.value)}
							placeholder="req-9f2a"
							className="font-mono text-xs"
						/>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor={envId}>Environment</Label>
						<Input
							id={envId}
							name="environment"
							type="text"
							autoCorrect="off"
							autoCapitalize="none"
							spellCheck={false}
							value={environment}
							onChange={(e) => setEnvironment(e.target.value)}
							placeholder="prod"
							className="font-mono text-xs"
						/>
					</div>
				</div>

				<div className="space-y-1.5">
					<Label htmlFor={messageId}>Pesan Log</Label>
					<Input
						id={messageId}
						name="message"
						type="text"
						required
						value={message}
						onChange={(e) => {
							setMessage(e.target.value);
							setInlineError(null);
						}}
						placeholder="Jelaskan kejadian atau error dari aplikasi"
					/>
				</div>

				<div className="space-y-1.5">
					<Label htmlFor={metadataId}>Metadata JSON (opsional)</Label>
					<p id={metadataHintId} className="text-xs text-muted-foreground">
						Objek, array, atau nilai JSON valid. Kosongkan jika tidak perlu.
					</p>
					<Textarea
						id={metadataId}
						name="metadata"
						aria-describedby={metadataHintId}
						value={metadataRaw}
						onChange={(e) => {
							setMetadataRaw(e.target.value);
							setInlineError(null);
						}}
						className="font-mono text-xs"
					/>
				</div>

				<div className="flex justify-end gap-2 pt-2">
					<Button
						type="button"
						variant="outline"
						onClick={() => setTestLogDialogOpen(false)}
					>
						Batal
					</Button>
					<Button type="submit" disabled={submitting}>
						<Send aria-hidden="true" />
						{submitting ? "Mengirim..." : "Kirim Log Sekarang"}
					</Button>
				</div>
			</form>
		</NativeDialog>
	);
}
