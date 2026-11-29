import { createFileRoute } from "@tanstack/react-router";
import { Copy, Mail, Save, Send, Sparkles, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import { InfoHint } from "../components/InfoHint";
import { MarkdownPreview } from "../components/MarkdownPreview";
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
import {
	discordSavedDigest,
	emailSavedDigest,
	fetchDigestOverview,
	generateDigest,
	saveDigestSettings,
} from "../lib/api";
import { formatRelativeTime, formatTimestamp } from "../lib/format";
import { useTelemetry } from "../lib/telemetry-context";
import { notify } from "../lib/toast";
import type { DigestRecord, DigestSettingsView } from "../lib/types";

export const Route = createFileRoute("/digest")({
	component: DigestPage,
});

function DigestPage() {
	const { apiKey, handleApiError } = useTelemetry();

	const [settings, setSettings] = useState<DigestSettingsView | null>(null);
	const [smtpConfigured, setSmtpConfigured] = useState(false);
	const [digests, setDigests] = useState<DigestRecord[]>([]);
	const [selectedId, setSelectedId] = useState<number | null>(null);

	const [windowHours, setWindowHours] = useState("24");
	const [generating, setGenerating] = useState(false);
	const [emailing, setEmailing] = useState(false);
	const [sendingDiscord, setSendingDiscord] = useState(false);
	const [savingSettings, setSavingSettings] = useState(false);
	const [emailOverride, setEmailOverride] = useState("");

	// Pengaturan AI & SMTP
	const [aiProvider, setAiProvider] = useState("fallback");
	const [aiBaseUrl, setAiBaseUrl] = useState("https://api.openai.com/v1");
	const [aiModel, setAiModel] = useState("gpt-4o-mini");
	const [aiLanguage, setAiLanguage] = useState("id");
	const [aiKeyDraft, setAiKeyDraft] = useState("");

	const [smtpHost, setSmtpHost] = useState("");
	const [smtpPort, setSmtpPort] = useState("587");
	const [smtpUser, setSmtpUser] = useState("");
	const [smtpPassDraft, setSmtpPassDraft] = useState("");
	const [smtpFrom, setSmtpFrom] = useState("");
	const [mailerTo, setMailerTo] = useState("");
	const [scheduleHours, setScheduleHours] = useState("0");

	const windowId = useId();
	const providerId = useId();
	const baseUrlId = useId();
	const modelId = useId();
	const langId = useId();
	const aiKeyId = useId();
	const smtpHostId = useId();
	const smtpPortId = useId();
	const smtpUserId = useId();
	const smtpPassId = useId();
	const smtpFromId = useId();
	const mailerToId = useId();
	const scheduleId = useId();
	const recipientOverrideId = useId();

	const syncFormFromSettings = useCallback((s: DigestSettingsView) => {
		setAiProvider(s.ai_provider);
		setAiBaseUrl(s.ai_base_url);
		setAiModel(s.ai_model);
		setAiLanguage(s.ai_language);
		setSmtpHost(s.smtp_host);
		setSmtpPort(String(s.smtp_port || 587));
		setSmtpUser(s.smtp_username);
		setSmtpFrom(s.smtp_from);
		setMailerTo(s.mailer_to);
		setScheduleHours(String(s.schedule_hours ?? 0));
	}, []);

	const loadData = useCallback(async () => {
		try {
			const res = await fetchDigestOverview();
			setSettings(res.settings);
			setSmtpConfigured(res.smtp_configured);
			setDigests(res.digests);
			syncFormFromSettings(res.settings);
			setSelectedId((prev) => prev ?? res.digests[0]?.id ?? null);
		} catch (err) {
			handleApiError(err, "Gagal Memuat AI Resume");
		}
	}, [handleApiError, syncFormFromSettings]);

	useEffect(() => {
		void loadData();
	}, [loadData]);

	const activeDigest =
		digests.find((d) => d.id === selectedId) ?? digests[0] ?? null;

	const handleProviderChange = (next: string) => {
		setAiProvider(next);
		if (next === "gemini") {
			setAiBaseUrl("https://generativelanguage.googleapis.com");
			setAiModel("gemini-2.5-flash");
		} else if (next === "anthropic") {
			setAiBaseUrl("https://api.anthropic.com");
			setAiModel("claude-3-5-haiku-latest");
		} else if (next === "openai") {
			setAiBaseUrl("https://api.openai.com/v1");
			setAiModel("gpt-4o-mini");
		} else {
			setAiModel("statistical-v1");
		}
	};

	const handleSaveSettings = async (e: FormEvent) => {
		e.preventDefault();
		setSavingSettings(true);
		try {
			const res = await saveDigestSettings(apiKey, {
				ai_provider: aiProvider,
				ai_base_url: aiBaseUrl.trim(),
				ai_model: aiModel.trim(),
				ai_language: aiLanguage,
				ai_api_key: aiKeyDraft.trim() || undefined,
				smtp_host: smtpHost.trim(),
				smtp_port: Number(smtpPort) || 587,
				smtp_username: smtpUser.trim(),
				smtp_password: smtpPassDraft.trim() || undefined,
				smtp_from: smtpFrom.trim(),
				mailer_to: mailerTo.trim(),
				schedule_hours: Number(scheduleHours) || 0,
			});
			setAiKeyDraft("");
			setSmtpPassDraft("");
			setSettings(res.settings);
			setSmtpConfigured(res.smtp_configured);
			notify.success(
				"Pengaturan AI & SMTP berhasil disimpan",
				"Pengaturan Disimpan",
			);
		} catch (err) {
			handleApiError(err, "Gagal Menyimpan Pengaturan");
		} finally {
			setSavingSettings(false);
		}
	};

	const handleClearSecret = async (which: "ai" | "smtp") => {
		try {
			const res = await saveDigestSettings(
				apiKey,
				which === "ai" ? { clear_ai_key: true } : { clear_smtp_password: true },
			);
			setSettings(res.settings);
			setSmtpConfigured(res.smtp_configured);
			notify.info(
				which === "ai" ? "AI API Key dihapus" : "Password SMTP dihapus",
				"Kredensial Dihapus",
			);
		} catch (err) {
			handleApiError(err, "Gagal Menghapus Kredensial");
		}
	};

	const handleGenerate = async (sendEmail: boolean) => {
		setGenerating(true);
		try {
			const res = await generateDigest(apiKey, {
				window_hours: Number(windowHours) || 24,
				send_email: sendEmail,
			});
			if (res.note) {
				notify.warning(res.note, "Catatan");
			} else {
				notify.success(
					sendEmail
						? "AI Resume dibuat & dikirim melalui email SMTP"
						: "AI Resume berhasil dibuat",
					"Resume Siap",
				);
			}
			setDigests((prev) => [res.digest, ...prev]);
			setSelectedId(res.digest.id);
		} catch (err) {
			handleApiError(err, "Gagal Membuat AI Resume");
		} finally {
			setGenerating(false);
		}
	};

	const handleSendEmailExisting = async () => {
		if (!activeDigest) {
			return;
		}
		setEmailing(true);
		try {
			const updated = await emailSavedDigest(
				apiKey,
				activeDigest.id,
				emailOverride,
			);
			setDigests((prev) =>
				prev.map((d) => (d.id === updated.id ? updated : d)),
			);
			notify.success(
				`Resume dikirim ke ${updated.emailed_to ?? "penerima"}`,
				"Email Terkirim",
			);
		} catch (err) {
			handleApiError(err, "Gagal Mengirim Email");
		} finally {
			setEmailing(false);
		}
	};

	const handleSendDiscordExisting = async () => {
		if (!activeDigest) {
			return;
		}
		setSendingDiscord(true);
		try {
			const res = await discordSavedDigest(apiKey, activeDigest.id);
			notify.success(
				`Resume diposting ke ${res.sent} channel Discord`,
				"Dikirim ke Discord",
			);
		} catch (err) {
			handleApiError(err, "Gagal Mengirim ke Discord");
		} finally {
			setSendingDiscord(false);
		}
	};

	const handleCopyMarkdown = async () => {
		if (!activeDigest) {
			return;
		}
		try {
			await navigator.clipboard.writeText(activeDigest.summary_markdown);
			notify.success("Laporan Markdown berhasil disalin", "Tersalin");
		} catch {
			notify.error("Izin clipboard ditolak browser", "Gagal Menyalin");
		}
	};

	return (
		<div className="space-y-6">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
				<div>
					<h1 className="kz-page-title font-semibold tracking-tight text-foreground">
						Mailer Resume with AI
					</h1>
					<p className="mt-1 text-xs text-muted-foreground sm:text-sm">
						Rangkum metrik uptime, sisa masa aktif SSL, dan tiket insiden aktif
						menggunakan model AI pilihan lalu pratinjau atau kirim via SMTP
						&amp; Discord.
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<div className="w-36">
						<Label htmlFor={windowId} className="sr-only">
							Rentang waktu ringkasan
						</Label>
						<Select value={windowHours} onValueChange={setWindowHours}>
							<SelectTrigger id={windowId}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="1">1 Jam Terakhir</SelectItem>
								<SelectItem value="6">6 Jam Terakhir</SelectItem>
								<SelectItem value="24">24 Jam Terakhir</SelectItem>
								<SelectItem value="72">3 Hari Terakhir</SelectItem>
								<SelectItem value="168">7 Hari Terakhir</SelectItem>
							</SelectContent>
						</Select>
					</div>
					<Button
						type="button"
						disabled={generating}
						onClick={() => void handleGenerate(false)}
					>
						<Sparkles aria-hidden="true" />
						{generating ? "Menyusun..." : "Buat Pratinjau"}
					</Button>
					{smtpConfigured ? (
						<Button
							type="button"
							variant="outline"
							disabled={generating}
							onClick={() => void handleGenerate(true)}
						>
							<Mail aria-hidden="true" />
							Buat &amp; Kirim Email
						</Button>
					) : null}
				</div>
			</div>

			<div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
				<div className="space-y-4 lg:col-span-7">
					<Card>
						<CardHeader className="border-b border-border pb-3">
							<div className="min-w-0">
								<CardTitle className="truncate text-base">
									{activeDigest
										? activeDigest.title
										: "Belum Ada Ringkasan AI yang Dibuat"}
								</CardTitle>
								<CardDescription className="mt-1 flex flex-wrap items-center gap-1.5">
									{activeDigest ? (
										<>
											<Badge
												variant="outline"
												className="font-mono text-[10px]"
											>
												{activeDigest.provider} · {activeDigest.model}
											</Badge>
											<Badge
												variant={
													activeDigest.status === "EMAILED"
														? "success"
														: activeDigest.status === "EMAIL_FAILED"
															? "destructive"
															: "secondary"
												}
												className="font-mono text-[10px]"
											>
												{activeDigest.status}
											</Badge>
											<span className="text-xs">
												{formatTimestamp(activeDigest.created_at)}
											</span>
										</>
									) : (
										"Klik Buat Pratinjau di pojok kanan atas untuk menyusun laporan seketika."
									)}
								</CardDescription>
							</div>
							{activeDigest ? (
								<CardAction className="flex flex-wrap gap-1.5">
									<Button
										type="button"
										variant="outline"
										size="sm"
										onClick={() => void handleCopyMarkdown()}
									>
										<Copy aria-hidden="true" />
										Salin
									</Button>
									<Button
										type="button"
										variant="outline"
										size="sm"
										disabled={sendingDiscord}
										onClick={() => void handleSendDiscordExisting()}
									>
										<Send aria-hidden="true" />
										Discord
									</Button>
								</CardAction>
							) : null}
						</CardHeader>

						<CardContent className="pt-4">
							{activeDigest ? (
								<div className="space-y-4">
									{activeDigest.error_message ? (
										<div className="rounded-md border border-[var(--warn)]/40 bg-[var(--warn)]/10 px-3 py-2 text-xs text-foreground">
											{activeDigest.error_message}
										</div>
									) : null}
									<MarkdownPreview markdown={activeDigest.summary_markdown} />

									<div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-end">
										<div className="flex-1 space-y-1">
											<Label htmlFor={recipientOverrideId} className="text-xs">
												Override Penerima SMTP (opsional)
											</Label>
											<Input
												id={recipientOverrideId}
												type="text"
												autoCorrect="off"
												autoCapitalize="none"
												spellCheck={false}
												value={emailOverride}
												onChange={(e) => setEmailOverride(e.target.value)}
												placeholder={
													settings?.mailer_to ||
													"team@example.com (butuh konfigurasi SMTP)"
												}
												className="text-xs"
											/>
										</div>
										<Button
											type="button"
											variant="outline"
											size="sm"
											disabled={
												emailing || (!smtpConfigured && !smtpHost.trim())
											}
											onClick={() => void handleSendEmailExisting()}
										>
											<Mail aria-hidden="true" />
											{emailing ? "Mengirim..." : "Kirim via SMTP"}
										</Button>
									</div>
								</div>
							) : (
								<div className="py-10 text-center text-sm text-muted-foreground">
									Tanpa kunci API AI eksternal sekalipun, Kuzunoha tetap
									menyusun laporan statistik eksekutif akurat menggunakan mode{" "}
									<strong>Statistical Fallback</strong>.
								</div>
							)}
						</CardContent>
					</Card>

					{digests.length > 0 ? (
						<Card>
							<CardHeader className="pb-2">
								<CardTitle className="text-sm">
									Arsip Riwayat Resume ({digests.length})
								</CardTitle>
							</CardHeader>
							<CardContent>
								<ul className="m-0 max-h-56 space-y-1.5 overflow-y-auto list-none p-0">
									{digests.map((d) => {
										const selected = d.id === activeDigest?.id;
										return (
											<li key={d.id}>
												<button
													type="button"
													onClick={() => setSelectedId(d.id)}
													className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors ${
														selected
															? "border-primary bg-accent font-medium"
															: "border-border hover:bg-muted/50"
													}`}
												>
													<span className="min-w-0 truncate">{d.title}</span>
													<span className="shrink-0 font-mono text-[11px] text-muted-foreground">
														{d.provider} · {formatRelativeTime(d.created_at)}
													</span>
												</button>
											</li>
										);
									})}
								</ul>
							</CardContent>
						</Card>
					) : null}
				</div>

				<Card className="lg:col-span-5">
					<CardHeader className="pb-3">
						<div className="flex items-center gap-1.5">
							<CardTitle className="text-base">
								Konfigurasi AI Provider &amp; SMTP
							</CardTitle>
							<InfoHint
								label="Penjelasan penyimpanan kredensial AI dan SMTP"
								title="Keamanan Kredensial AI & SMTP"
								description="Pengaturan disimpan aman di tabel SQLite lokal (atau dibaca dari file .env). API Key AI dan password SMTP selalu disamarkan pada respons API."
							/>
						</div>
						<CardDescription>
							Tersimpan di SQLite (atau dibaca dari{" "}
							<code className="font-mono">.env</code>). Kunci rahasia selalu
							disamarkan saat dibaca.
						</CardDescription>
					</CardHeader>
					<CardContent>
						<form onSubmit={handleSaveSettings} className="space-y-4">
							<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
								<div className="space-y-1.5">
									<div className="flex items-center gap-1">
										<Label htmlFor={providerId}>AI Provider</Label>
										<InfoHint
											label="Penjelasan pilihan AI Provider"
											title="Mode Analitik vs LLM"
											description="Statistical Fallback bekerja 100% offline dan gratis. Jika memakai OpenAI/Groq/OpenRouter/Ollama/Gemini/Anthropic dan koneksi gagal, sistem otomatis beralih aman ke Fallback."
										/>
									</div>
									<Select
										value={aiProvider}
										onValueChange={handleProviderChange}
									>
										<SelectTrigger id={providerId}>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="fallback">
												Statistical Fallback (Offline)
											</SelectItem>
											<SelectItem value="openai">
												OpenAI / Groq / Ollama
											</SelectItem>
											<SelectItem value="gemini">Google Gemini API</SelectItem>
											<SelectItem value="anthropic">
												Anthropic Claude
											</SelectItem>
										</SelectContent>
									</Select>
								</div>

								<div className="space-y-1.5">
									<Label htmlFor={langId}>Bahasa Ringkasan</Label>
									<Select value={aiLanguage} onValueChange={setAiLanguage}>
										<SelectTrigger id={langId}>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="id">Bahasa Indonesia</SelectItem>
											<SelectItem value="en">English</SelectItem>
										</SelectContent>
									</Select>
								</div>
							</div>

							{aiProvider !== "fallback" ? (
								<>
									<div className="space-y-1.5">
										<Label htmlFor={baseUrlId}>AI Base URL</Label>
										<Input
											id={baseUrlId}
											type="url"
											autoCorrect="off"
											autoCapitalize="none"
											spellCheck={false}
											value={aiBaseUrl}
											onChange={(e) => setAiBaseUrl(e.target.value)}
											className="font-mono text-xs"
										/>
									</div>

									<div className="space-y-1.5">
										<Label htmlFor={modelId}>Model ID</Label>
										<Input
											id={modelId}
											type="text"
											autoCorrect="off"
											autoCapitalize="none"
											spellCheck={false}
											value={aiModel}
											onChange={(e) => setAiModel(e.target.value)}
											className="font-mono text-xs"
										/>
									</div>

									<div className="space-y-1.5">
										<div className="flex items-center justify-between">
											<Label htmlFor={aiKeyId}>AI API Key</Label>
											{settings?.has_ai_key ? (
												<button
													type="button"
													onClick={() => void handleClearSecret("ai")}
													className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[var(--down)] hover:underline"
												>
													<Trash2 className="size-3" aria-hidden="true" />
													Hapus ({settings.ai_key_masked})
												</button>
											) : null}
										</div>
										<Input
											id={aiKeyId}
											type="password"
											autoComplete="off"
											value={aiKeyDraft}
											onChange={(e) => setAiKeyDraft(e.target.value)}
											placeholder={
												settings?.has_ai_key
													? `Tersimpan (${settings.ai_key_masked})`
													: "Kosongkan untuk Ollama lokal / isi key API"
											}
											className="font-mono text-xs"
										/>
									</div>
								</>
							) : null}

							<details
								open={smtpConfigured}
								className="rounded-lg border border-border bg-muted/20 p-3"
							>
								<summary className="cursor-pointer text-xs font-semibold text-foreground">
									Pengiriman Email SMTP Opsional (
									{smtpConfigured ? "Terkonfigurasi" : "Belum Diatur"})
								</summary>
								<div className="mt-3 space-y-3">
									<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
										<div className="space-y-1.5 sm:col-span-2">
											<Label htmlFor={smtpHostId}>SMTP Host</Label>
											<Input
												id={smtpHostId}
												type="text"
												autoCorrect="off"
												autoCapitalize="none"
												spellCheck={false}
												value={smtpHost}
												onChange={(e) => setSmtpHost(e.target.value)}
												placeholder="smtp.gmail.com"
												className="font-mono text-xs"
											/>
										</div>
										<div className="space-y-1.5">
											<Label htmlFor={smtpPortId}>Port</Label>
											<Input
												id={smtpPortId}
												type="text"
												inputMode="numeric"
												value={smtpPort}
												onChange={(e) => setSmtpPort(e.target.value)}
												className="font-mono text-xs"
											/>
										</div>
									</div>

									<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
										<div className="space-y-1.5">
											<Label htmlFor={smtpUserId}>Username SMTP</Label>
											<Input
												id={smtpUserId}
												type="text"
												autoCorrect="off"
												autoCapitalize="none"
												spellCheck={false}
												value={smtpUser}
												onChange={(e) => setSmtpUser(e.target.value)}
												className="font-mono text-xs"
											/>
										</div>
										<div className="space-y-1.5">
											<div className="flex items-center justify-between">
												<Label htmlFor={smtpPassId}>Password SMTP</Label>
												{settings?.has_smtp_password ? (
													<button
														type="button"
														onClick={() => void handleClearSecret("smtp")}
														className="cursor-pointer text-[11px] text-[var(--down)] hover:underline"
													>
														Hapus
													</button>
												) : null}
											</div>
											<Input
												id={smtpPassId}
												type="password"
												autoComplete="off"
												value={smtpPassDraft}
												onChange={(e) => setSmtpPassDraft(e.target.value)}
												placeholder={
													settings?.has_smtp_password
														? "Tersimpan (••••)"
														: "App password / token SMTP"
												}
												className="font-mono text-xs"
											/>
										</div>
									</div>

									<div className="space-y-1.5">
										<Label htmlFor={smtpFromId}>Alamat Pengirim (From)</Label>
										<Input
											id={smtpFromId}
											type="email"
											autoCorrect="off"
											autoCapitalize="none"
											spellCheck={false}
											value={smtpFrom}
											onChange={(e) => setSmtpFrom(e.target.value)}
											placeholder="Kuzunoha <alerts@example.com>"
											className="text-xs"
										/>
									</div>

									<div className="space-y-1.5">
										<Label htmlFor={mailerToId}>
											Daftar Penerima (pisahkan koma)
										</Label>
										<Input
											id={mailerToId}
											type="text"
											autoCorrect="off"
											autoCapitalize="none"
											spellCheck={false}
											value={mailerTo}
											onChange={(e) => setMailerTo(e.target.value)}
											placeholder="oncall@example.com, sre@example.com"
											className="text-xs"
										/>
									</div>

									<div className="space-y-1.5">
										<div className="flex items-center gap-1">
											<Label htmlFor={scheduleId}>Jadwal Kirim Otomatis</Label>
											<InfoHint
												label="Penjelasan jadwal otomatis Mailer Resume"
												title="Scheduler Otomatis 15 Menit"
												description="Worker mengecek interval jadwal setiap 15 menit. Bila melampaui batas jam yang dipilih dan SMTP siap, ringkasan dikirim otomatis."
											/>
										</div>
										<Select
											value={scheduleHours}
											onValueChange={setScheduleHours}
										>
											<SelectTrigger id={scheduleId}>
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="0">Manual saja</SelectItem>
												<SelectItem value="24">
													Setiap 24 jam (Harian)
												</SelectItem>
												<SelectItem value="168">
													Setiap 7 hari (Mingguan)
												</SelectItem>
											</SelectContent>
										</Select>
									</div>
								</div>
							</details>

							<Button
								type="submit"
								disabled={savingSettings}
								className="w-full"
							>
								<Save aria-hidden="true" />
								{savingSettings ? "Menyimpan..." : "Simpan Pengaturan Digest"}
							</Button>
						</form>
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
