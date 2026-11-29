import {
	Check,
	CheckCircle2,
	Copy,
	Eye,
	EyeOff,
	KeyRound,
	RefreshCw,
} from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { useTelemetry } from "../lib/telemetry-context";
import { notify } from "../lib/toast";
import { InfoHint } from "./InfoHint";
import { InlineAlert } from "./InlineAlert";
import { NativeDialog } from "./NativeDialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export function ApiKeyDialog() {
	const {
		apiKey,
		apiKeyMode,
		apiKeySource,
		apiKeyMasked,
		envHasKey,
		envSyncEnabled,
		setApiKey,
		syncEnvKey,
		apiKeyDialogOpen,
		setApiKeyDialogOpen,
	} = useTelemetry();

	const [draft, setDraft] = useState(apiKey);
	const [showKey, setShowKey] = useState(false);
	const [copied, setCopied] = useState(false);
	const [syncing, setSyncing] = useState(false);
	const [dialogFeedback, setDialogFeedback] = useState<{
		variant: "error" | "success" | "info";
		message: string;
	} | null>(null);

	const inputId = useId();
	const hintId = useId();

	useEffect(() => {
		if (apiKeyDialogOpen) {
			setDraft(apiKey);
			setShowKey(false);
			setDialogFeedback(null);
		}
	}, [apiKey, apiKeyDialogOpen]);

	const handleSubmit = (e: FormEvent) => {
		e.preventDefault();
		if (!draft.trim()) {
			setDialogFeedback({
				variant: "error",
				message:
					"Masukkan API Key manual atau klik Hubungkan Ulang ke .env di atas.",
			});
			return;
		}
		setApiKey(draft);
		setApiKeyDialogOpen(false);
		notify.success(
			"API Key manual disimpan ke browser storage",
			"API Key Diperbarui",
		);
	};

	const handleSyncEnv = async () => {
		setSyncing(true);
		const ok = await syncEnvKey();
		setSyncing(false);
		if (ok) {
			setApiKeyDialogOpen(false);
			notify.success(
				`UI tersambung otomatis dengan INGEST_API_KEY dari ${apiKeySource}`,
				"Tersambung dengan .env",
			);
		} else {
			setDialogFeedback({
				variant: "error",
				message:
					"Auto-sync .env tidak aktif (DASHBOARD_SYNC_ENV_KEY=false) atau gagal menghubungi backend.",
			});
		}
	};

	const handleCopyKey = async () => {
		const target = draft.trim() || apiKey;
		if (!target) {
			return;
		}
		try {
			await navigator.clipboard.writeText(target);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1600);
		} catch {
			setDialogFeedback({
				variant: "error",
				message: "Izin clipboard ditolak browser. Salin secara manual.",
			});
		}
	};

	return (
		<NativeDialog
			open={apiKeyDialogOpen}
			onClose={() => setApiKeyDialogOpen(false)}
			title="Koneksi INGEST_API_KEY"
			subtitle="Kunci autentikasi untuk mengirim log (Test Log), mengelola monitor, tiket insiden, notifikasi, dan AI Resume."
		>
			<div className="space-y-4">
				{/* .env Connection Summary */}
				<div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-1.5 font-semibold text-foreground">
							<span>Sinkronisasi .env Root</span>
							<InfoHint
								label="Penjelasan sinkronisasi API Key dengan file .env"
								title="Integrasi Root .env"
								description="Saat server berjalan, backend membaca INGEST_API_KEY dari file .env di root project. Mode Auto-Sync menyambungkan browser secara otomatis tanpa perlu salin-tempel manual."
							/>
						</div>
						{apiKeyMode === "env" && envHasKey ? (
							<Badge variant="success" className="gap-1">
								<CheckCircle2 className="size-3" aria-hidden="true" />
								Tersambung ({apiKeySource})
							</Badge>
						) : envSyncEnabled ? (
							<Badge variant="outline">Mode Manual</Badge>
						) : (
							<Badge variant="warning">Auto-Sync Nonaktif</Badge>
						)}
					</div>

					<p className="mt-1.5 text-muted-foreground leading-relaxed">
						Sumber aktif backend:{" "}
						<code className="rounded bg-background px-1.5 py-0.5 font-mono text-foreground">
							{apiKeySource}
						</code>{" "}
						{apiKeyMasked ? (
							<>
								· Masked:{" "}
								<code className="font-mono text-foreground">
									{apiKeyMasked}
								</code>
							</>
						) : null}
					</p>

					{envHasKey && apiKeyMode !== "env" ? (
						<div className="mt-2.5">
							<Button
								type="button"
								size="sm"
								variant="outline"
								disabled={syncing}
								onClick={() => void handleSyncEnv()}
							>
								<RefreshCw
									className={syncing ? "animate-spin" : ""}
									aria-hidden="true"
								/>
								Hubungkan Kembali ke {apiKeySource}
							</Button>
						</div>
					) : null}
				</div>

				{dialogFeedback ? (
					<InlineAlert
						variant={dialogFeedback.variant}
						message={dialogFeedback.message}
					/>
				) : null}

				<form onSubmit={handleSubmit} className="space-y-4">
					<div className="space-y-1.5">
						<Label htmlFor={inputId}>
							Nilai Kunci Header <code className="font-mono">x-api-key</code>
						</Label>
						<p id={hintId} className="text-xs text-muted-foreground">
							Otomatis terisi dari <code className="font-mono">.env</code> saat
							mode sync aktif, atau ubah manual untuk override per-browser.
						</p>
						<div className="flex gap-1.5">
							<Input
								id={inputId}
								type={showKey ? "text" : "password"}
								value={draft}
								onChange={(e) => {
									setDraft(e.target.value);
									setDialogFeedback(null);
								}}
								aria-describedby={hintId}
								placeholder="Masukkan INGEST_API_KEY..."
								autoComplete="off"
								autoCorrect="off"
								autoCapitalize="none"
								spellCheck={false}
								className="font-mono text-xs"
							/>
							<Button
								type="button"
								variant="outline"
								size="icon"
								onClick={() => setShowKey((prev) => !prev)}
								aria-label={
									showKey ? "Sembunyikan API Key" : "Tampilkan API Key"
								}
							>
								{showKey ? (
									<EyeOff aria-hidden="true" />
								) : (
									<Eye aria-hidden="true" />
								)}
							</Button>
							<Button
								type="button"
								variant="outline"
								size="icon"
								onClick={() => void handleCopyKey()}
								aria-label="Salin API Key"
							>
								{copied ? (
									<Check aria-hidden="true" />
								) : (
									<Copy aria-hidden="true" />
								)}
							</Button>
						</div>
					</div>

					<details className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
						<summary className="cursor-pointer font-medium text-foreground">
							Contoh Pemakaian di CLI / Aplikasi Lain
						</summary>
						<pre className="mt-2 overflow-x-auto rounded bg-muted/60 p-2.5 font-mono text-[11px] text-foreground">
							{`# Generate / rotate key ke .env root:\nkuzunoha init-env\n\n# Ship log otomatis membaca INGEST_API_KEY dari .env:\nkuzunoha tail /var/log/app.log --service my-api`}
						</pre>
					</details>

					<div className="flex flex-wrap items-center justify-between gap-2 pt-1">
						{envHasKey ? (
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={syncing}
								onClick={() => void handleSyncEnv()}
							>
								<RefreshCw
									className={syncing ? "animate-spin" : ""}
									aria-hidden="true"
								/>
								Pakai Kunci .env
							</Button>
						) : (
							<span />
						)}
						<div className="flex items-center gap-2">
							<Button
								type="button"
								variant="outline"
								onClick={() => setApiKeyDialogOpen(false)}
							>
								Tutup
							</Button>
							<Button type="submit">
								<KeyRound aria-hidden="true" />
								Simpan Override Manual
							</Button>
						</div>
					</div>
				</form>
			</div>
		</NativeDialog>
	);
}
