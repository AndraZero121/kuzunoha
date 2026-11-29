import { createFileRoute } from "@tanstack/react-router";
import {
	BellRing,
	CheckCircle2,
	Pause,
	Play,
	Plus,
	RefreshCw,
	Send,
	Trash2,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import { InfoHint } from "../components/InfoHint";
import { InlineAlert } from "../components/InlineAlert";
import { NativeDialog } from "../components/NativeDialog";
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
import { Switch } from "../components/ui/switch";
import { Textarea } from "../components/ui/textarea";
import {
	ApiError,
	createNotificationChannel,
	deleteNotificationChannel,
	fetchNotifications,
	sendManualNotification,
	testNotificationChannel,
	updateNotificationChannel,
} from "../lib/api";
import { formatRelativeTime } from "../lib/format";
import { useTelemetry } from "../lib/telemetry-context";
import { notify } from "../lib/toast";
import type {
	NotificationChannelView,
	NotificationDeliveryRecord,
} from "../lib/types";

export const Route = createFileRoute("/notifications")({
	component: NotificationsPage,
});

function NotificationsPage() {
	const { apiKey, handleApiError } = useTelemetry();

	const [channels, setChannels] = useState<NotificationChannelView[]>([]);
	const [deliveries, setDeliveries] = useState<NotificationDeliveryRecord[]>(
		[],
	);
	const [hasEnvWebhook, setHasEnvWebhook] = useState(false);
	const [loading, setLoading] = useState(true);

	// Tambah channel
	const [name, setName] = useState("");
	const [webhookUrl, setWebhookUrl] = useState("");
	const [cooldownSecs, setCooldownSecs] = useState("300");
	const [notifyDown, setNotifyDown] = useState(true);
	const [notifyRecovery, setNotifyRecovery] = useState(true);
	const [notifySsl, setNotifySsl] = useState(true);
	const [notifyErrorLogs, setNotifyErrorLogs] = useState(true);
	const [creating, setCreating] = useState(false);
	const [channelError, setChannelError] = useState<string | null>(null);

	// Kirim notifikasi manual
	const [manualTitle, setManualTitle] = useState("");
	const [manualMessage, setManualMessage] = useState("");
	const [manualSeverity, setManualSeverity] = useState("INFO");
	const [manualTicketId, setManualTicketId] = useState("");
	const [manualChannelId, setManualChannelId] = useState("ALL");
	const [sendingManual, setSendingManual] = useState(false);
	const [manualError, setManualError] = useState<string | null>(null);

	const [testingId, setTestingId] = useState<number | null>(null);
	const [deleteTarget, setDeleteTarget] =
		useState<NotificationChannelView | null>(null);
	const [deleting, setDeleting] = useState(false);

	const nameId = useId();
	const webhookId = useId();
	const cooldownId = useId();
	const downSwitchId = useId();
	const recoverySwitchId = useId();
	const sslSwitchId = useId();
	const errorSwitchId = useId();
	const manualTitleId = useId();
	const manualSeverityId = useId();
	const manualTicketFieldId = useId();
	const manualTargetId = useId();
	const manualMessageId = useId();
	const deliveriesTitleId = useId();

	const loadData = useCallback(async () => {
		setLoading(true);
		try {
			const res = await fetchNotifications();
			setChannels(res.channels);
			setDeliveries(res.deliveries);
			setHasEnvWebhook(res.has_env_webhook);
		} catch (err) {
			handleApiError(err, "Gagal Memuat Konfigurasi Notifikasi");
		} finally {
			setLoading(false);
		}
	}, [handleApiError]);

	useEffect(() => {
		void loadData();
	}, [loadData]);

	const handleCreateChannel = async (e: FormEvent) => {
		e.preventDefault();
		setChannelError(null);
		if (!name.trim() || !webhookUrl.trim()) {
			setChannelError("Nama channel dan URL Discord Webhook wajib diisi.");
			return;
		}
		setCreating(true);
		try {
			const created = await createNotificationChannel(apiKey, {
				name: name.trim(),
				webhook_url: webhookUrl.trim(),
				cooldown_secs: Number(cooldownSecs) || 300,
				notify_down: notifyDown,
				notify_recovery: notifyRecovery,
				notify_ssl: notifySsl,
				notify_error_logs: notifyErrorLogs,
			});
			setName("");
			setWebhookUrl("");
			await loadData();
			notify.success(
				`Channel Discord "${created.name}" berhasil ditambahkan`,
				"Channel Ditambahkan",
			);
		} catch (err) {
			if (err instanceof ApiError) {
				setChannelError(err.message);
			} else {
				handleApiError(err, "Gagal Menambah Channel");
			}
		} finally {
			setCreating(false);
		}
	};

	const handleManualSend = async (e: FormEvent) => {
		e.preventDefault();
		setManualError(null);
		if (!manualTitle.trim() || !manualMessage.trim()) {
			setManualError("Judul dan isi pesan notifikasi wajib diisi.");
			return;
		}
		setSendingManual(true);
		try {
			const res = await sendManualNotification(apiKey, {
				title: manualTitle.trim(),
				message: manualMessage.trim(),
				severity: manualSeverity,
				ticket_id: manualTicketId.trim() || undefined,
				channel_id:
					manualChannelId === "ALL" ? undefined : Number(manualChannelId),
			});
			setManualTitle("");
			setManualMessage("");
			setManualTicketId("");
			await loadData();
			notify.success(
				`Notifikasi dikirim ke ${res.sent} target Discord`,
				"Notifikasi Terkirim",
			);
		} catch (err) {
			if (err instanceof ApiError) {
				setManualError(err.message);
			} else {
				handleApiError(err, "Gagal Mengirim Notifikasi Manual");
			}
		} finally {
			setSendingManual(false);
		}
	};

	const handleToggleEnabled = async (ch: NotificationChannelView) => {
		try {
			await updateNotificationChannel(apiKey, ch.id, { enabled: !ch.enabled });
			await loadData();
			notify.info(
				`${ch.name} ${ch.enabled ? "dijeda" : "diaktifkan"}`,
				"Channel Diperbarui",
			);
		} catch (err) {
			handleApiError(err, "Gagal Mengubah Status Channel");
		}
	};

	const handleTestChannel = async (ch: NotificationChannelView) => {
		setTestingId(ch.id);
		try {
			await testNotificationChannel(apiKey, ch.id);
			await loadData();
			notify.success(`Embed pengujian dikirim ke ${ch.name}`, "Webhook OK");
		} catch (err) {
			handleApiError(err, "Uji Webhook Gagal");
			await loadData();
		} finally {
			setTestingId(null);
		}
	};

	const handleDeleteConfirm = async () => {
		if (!deleteTarget) {
			return;
		}
		setDeleting(true);
		try {
			await deleteNotificationChannel(apiKey, deleteTarget.id);
			setDeleteTarget(null);
			await loadData();
			notify.success("Channel Discord berhasil dihapus", "Channel Dihapus");
		} catch (err) {
			handleApiError(err, "Gagal Menghapus Channel");
		} finally {
			setDeleting(false);
		}
	};

	return (
		<div className="space-y-6">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
				<div>
					<h1 className="kz-page-title font-semibold tracking-tight text-foreground">
						Notifikasi &amp; Peringatan Discord
					</h1>
					<p className="mt-1 text-xs text-muted-foreground sm:text-sm">
						Kirim alert otomatis ke Discord Webhook saat server down, pulih, SSL
						mendekati kedaluwarsa, atau terjadi log ERROR/FATAL.
					</p>
				</div>
				<div className="flex items-center gap-2">
					{hasEnvWebhook ? (
						<Badge variant="success">DISCORD_WEBHOOK_URL (.env) Aktif</Badge>
					) : null}
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => void loadData()}
						disabled={loading}
					>
						<RefreshCw
							className={loading ? "animate-spin" : ""}
							aria-hidden="true"
						/>
						Muat Ulang
					</Button>
				</div>
			</div>

			<div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
				<Card className="lg:col-span-6">
					<CardHeader className="pb-3">
						<CardTitle className="flex items-center gap-2 text-base">
							<Send
								className="size-4 text-muted-foreground"
								aria-hidden="true"
							/>
							Kirim Notifikasi Manual
							<InfoHint
								label="Penjelasan kirim notifikasi manual"
								title="Broadcast Insiden Manual"
								description="Berguna untuk mengumumkan jadwal pemeliharaan, eskalasi tiket mendesak, atau verifikasi koneksi Discord ke seluruh/sebagian channel aktif."
							/>
						</CardTitle>
						<CardDescription>
							Kirim pesan embed Discord instan dengan severity dan referensi
							Ticket ID opsional.
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-3.5">
						{manualError ? (
							<InlineAlert variant="error" message={manualError} />
						) : null}

						<form onSubmit={handleManualSend} className="space-y-3.5">
							<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
								<div className="space-y-1.5">
									<Label htmlFor={manualTitleId}>Judul Notifikasi</Label>
									<Input
										id={manualTitleId}
										name="title"
										type="text"
										required
										value={manualTitle}
										onChange={(e) => {
											setManualTitle(e.target.value);
											setManualError(null);
										}}
										placeholder="Pemeliharaan Terjadwal DB"
									/>
								</div>
								<div className="space-y-1.5">
									<Label htmlFor={manualSeverityId}>Tingkat Severity</Label>
									<Select
										value={manualSeverity}
										onValueChange={setManualSeverity}
									>
										<SelectTrigger id={manualSeverityId}>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="INFO">INFO (Biru)</SelectItem>
											<SelectItem value="WARN">WARN (Kuning)</SelectItem>
											<SelectItem value="ERROR">ERROR (Merah)</SelectItem>
											<SelectItem value="FATAL">FATAL (Merah Gelap)</SelectItem>
										</SelectContent>
									</Select>
								</div>
							</div>

							<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
								<div className="space-y-1.5">
									<Label htmlFor={manualTargetId}>Channel Tujuan</Label>
									<Select
										value={manualChannelId}
										onValueChange={setManualChannelId}
									>
										<SelectTrigger id={manualTargetId}>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="ALL">Semua channel aktif</SelectItem>
											{channels.map((ch) => (
												<SelectItem key={ch.id} value={String(ch.id)}>
													{ch.name}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1.5">
									<Label htmlFor={manualTicketFieldId}>
										Ticket ID (opsional)
									</Label>
									<Input
										id={manualTicketFieldId}
										name="ticket_id"
										type="text"
										autoCorrect="off"
										autoCapitalize="none"
										spellCheck={false}
										value={manualTicketId}
										onChange={(e) => setManualTicketId(e.target.value)}
										placeholder="KZN-20261129-..."
										className="font-mono text-xs"
									/>
								</div>
							</div>

							<div className="space-y-1.5">
								<Label htmlFor={manualMessageId}>Pesan Detail</Label>
								<Textarea
									id={manualMessageId}
									name="message"
									required
									value={manualMessage}
									onChange={(e) => {
										setManualMessage(e.target.value);
										setManualError(null);
									}}
									placeholder="Tulis rincian insiden, dampak layanan, atau pengumuman untuk tim..."
								/>
							</div>

							<Button type="submit" disabled={sendingManual}>
								<Send aria-hidden="true" />
								{sendingManual ? "Mengirim..." : "Kirim ke Discord"}
							</Button>
						</form>
					</CardContent>
				</Card>

				<Card className="lg:col-span-6">
					<CardHeader className="pb-3">
						<CardTitle className="flex items-center gap-2 text-base">
							<BellRing
								className="size-4 text-muted-foreground"
								aria-hidden="true"
							/>
							Tambah Channel Discord Webhook
							<InfoHint
								label="Penjelasan keamanan webhook Discord"
								title="Validasi & Masking Webhook"
								description="Hanya domain resmi discord.com dan discordapp.com yang diizinkan. Token webhook disamarkan di antarmuka dan API baca (GET) sehingga tidak pernah bocor."
							/>
						</CardTitle>
						<CardDescription>
							Token webhook disamarkan otomatis pada pembacaan dan diverifikasi
							ke domain resmi Discord.
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-3.5">
						{channelError ? (
							<InlineAlert variant="error" message={channelError} />
						) : null}

						<form onSubmit={handleCreateChannel} className="space-y-3.5">
							<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
								<div className="space-y-1.5 sm:col-span-2">
									<Label htmlFor={nameId}>Nama Channel</Label>
									<Input
										id={nameId}
										name="name"
										type="text"
										required
										value={name}
										onChange={(e) => {
											setName(e.target.value);
											setChannelError(null);
										}}
										placeholder="#ops-alerts"
									/>
								</div>
								<div className="space-y-1.5">
									<div className="flex items-center gap-1">
										<Label htmlFor={cooldownId}>Cooldown (dtk)</Label>
										<InfoHint
											label="Penjelasan cooldown deduplikasi notifikasi"
											title="Cooldown Anti-Spam"
											description="Mencegah alert serupa dikirim berulang-ulang terlalu cepat saat layanan flapping atau banjir log error, menghindari rate limit Discord."
										/>
									</div>
									<Input
										id={cooldownId}
										name="cooldown_secs"
										type="text"
										inputMode="numeric"
										value={cooldownSecs}
										onChange={(e) => setCooldownSecs(e.target.value)}
										className="font-mono"
									/>
								</div>
							</div>

							<div className="space-y-1.5">
								<Label htmlFor={webhookId}>URL Discord Webhook</Label>
								<Input
									id={webhookId}
									name="webhook_url"
									type="url"
									required
									autoCorrect="off"
									autoCapitalize="none"
									spellCheck={false}
									value={webhookUrl}
									onChange={(e) => {
										setWebhookUrl(e.target.value);
										setChannelError(null);
									}}
									placeholder="https://discord.com/api/webhooks/..."
									className="font-mono text-xs"
								/>
							</div>

							<div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
								<div className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5">
									<Label htmlFor={downSwitchId} className="cursor-pointer">
										Monitor Down
									</Label>
									<Switch
										id={downSwitchId}
										checked={notifyDown}
										onCheckedChange={setNotifyDown}
									/>
								</div>
								<div className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5">
									<Label htmlFor={recoverySwitchId} className="cursor-pointer">
										Monitor Pulih
									</Label>
									<Switch
										id={recoverySwitchId}
										checked={notifyRecovery}
										onCheckedChange={setNotifyRecovery}
									/>
								</div>
								<div className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5">
									<Label htmlFor={sslSwitchId} className="cursor-pointer">
										SSL &le; 14 Hari
									</Label>
									<Switch
										id={sslSwitchId}
										checked={notifySsl}
										onCheckedChange={setNotifySsl}
									/>
								</div>
								<div className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5">
									<Label htmlFor={errorSwitchId} className="cursor-pointer">
										Log ERROR / FATAL
									</Label>
									<Switch
										id={errorSwitchId}
										checked={notifyErrorLogs}
										onCheckedChange={setNotifyErrorLogs}
									/>
								</div>
							</div>

							<Button type="submit" disabled={creating}>
								<Plus aria-hidden="true" />
								{creating ? "Menyimpan..." : "Tambah Channel Webhook"}
							</Button>
						</form>
					</CardContent>
				</Card>
			</div>

			<Card>
				<CardHeader className="pb-3">
					<CardTitle className="text-base">
						Channel Discord Terdaftar ({channels.length})
					</CardTitle>
				</CardHeader>
				<CardContent>
					{channels.length === 0 ? (
						<p className="text-sm text-muted-foreground">
							Belum ada channel Discord di SQLite. Tambahkan lewat formulir di
							atas atau atur{" "}
							<code className="font-mono">DISCORD_WEBHOOK_URL</code> di file{" "}
							<code className="font-mono">.env</code>.
						</p>
					) : (
						<div className="grid grid-cols-1 gap-3 md:grid-cols-2">
							{channels.map((ch) => (
								<div
									key={ch.id}
									className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4"
								>
									<div className="space-y-1.5">
										<div className="flex items-center justify-between gap-2">
											<span className="font-semibold text-foreground">
												{ch.name}
											</span>
											<Badge variant={ch.enabled ? "success" : "outline"}>
												{ch.enabled ? "Aktif" : "Dijeda"}
											</Badge>
										</div>
										<div className="break-all font-mono text-[11px] text-muted-foreground">
											{ch.webhook_masked}
										</div>
										<div className="flex flex-wrap gap-1.5 pt-1 text-[11px] text-muted-foreground">
											{ch.notify_down ? (
												<Badge variant="outline">Down</Badge>
											) : null}
											{ch.notify_recovery ? (
												<Badge variant="outline">Recovery</Badge>
											) : null}
											{ch.notify_ssl ? (
												<Badge variant="outline">SSL</Badge>
											) : null}
											{ch.notify_error_logs ? (
												<Badge variant="outline">ERROR/FATAL</Badge>
											) : null}
											<Badge variant="secondary" className="font-mono">
												cooldown {ch.cooldown_secs}s
											</Badge>
										</div>
									</div>

									<div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border/70 pt-2.5">
										<Button
											type="button"
											variant="outline"
											size="sm"
											disabled={testingId === ch.id}
											onClick={() => void handleTestChannel(ch)}
										>
											<CheckCircle2 aria-hidden="true" />
											{testingId === ch.id ? "Menguji..." : "Uji Webhook"}
										</Button>
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											onClick={() => void handleToggleEnabled(ch)}
											aria-label={
												ch.enabled ? `Jeda ${ch.name}` : `Aktifkan ${ch.name}`
											}
										>
											{ch.enabled ? (
												<Pause aria-hidden="true" />
											) : (
												<Play aria-hidden="true" />
											)}
										</Button>
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											className="text-[var(--down)]"
											onClick={() => setDeleteTarget(ch)}
											aria-label={`Hapus ${ch.name}`}
										>
											<Trash2 aria-hidden="true" />
										</Button>
									</div>
								</div>
							))}
						</div>
					)}
				</CardContent>
			</Card>

			<Card className="overflow-hidden">
				<CardHeader className="border-b border-border pb-3">
					<CardTitle id={deliveriesTitleId} className="text-base">
						Riwayat Audit Pengiriman ({deliveries.length})
					</CardTitle>
					<CardAction>
						<span className="text-xs text-muted-foreground">
							50 percobaan pengiriman terbaru
						</span>
					</CardAction>
				</CardHeader>

				<section
					// biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable table region requires keyboard focusability
					tabIndex={0}
					aria-labelledby={deliveriesTitleId}
					className="telemetry-table-wrap"
				>
					<table className="telemetry-table telemetry-table--stack-wide">
						<caption className="sr-only">
							Log audit pengiriman notifikasi webhook Discord
						</caption>
						<thead>
							<tr>
								<th scope="col">Waktu</th>
								<th scope="col">Channel</th>
								<th scope="col">Event</th>
								<th scope="col">Ringkasan</th>
								<th scope="col">Status</th>
							</tr>
						</thead>
						<tbody>
							{deliveries.length === 0 ? (
								<tr>
									<td
										colSpan={5}
										className="py-8 text-center text-sm text-muted-foreground"
									>
										Belum ada riwayat pengiriman notifikasi.
									</td>
								</tr>
							) : (
								deliveries.map((d) => (
									<tr key={d.id}>
										<th
											scope="row"
											data-label="Waktu"
											className="font-mono text-xs font-normal whitespace-nowrap text-muted-foreground"
										>
											{formatRelativeTime(d.delivered_at)}
										</th>
										<td data-label="Channel" className="text-xs font-medium">
											{d.channel_name}
										</td>
										<td data-label="Event">
											<Badge
												variant="outline"
												className="font-mono text-[10px]"
											>
												{d.event_type}
											</Badge>
										</td>
										<td
											data-label="Ringkasan"
											className="max-w-full break-words text-xs md:max-w-md md:truncate"
										>
											{d.summary}
											{d.error_message ? (
												<span className="block text-[11px] text-[var(--down)]">
													{d.error_message}
												</span>
											) : null}
										</td>
										<td data-label="Status">
											<Badge
												variant={
													d.status === "SENT" ? "success" : "destructive"
												}
												className="font-mono"
											>
												{d.status}
												{d.response_code ? ` (${d.response_code})` : ""}
											</Badge>
										</td>
									</tr>
								))
							)}
						</tbody>
					</table>
				</section>
			</Card>

			<NativeDialog
				open={deleteTarget !== null}
				onClose={() => setDeleteTarget(null)}
				title="Hapus Channel Discord?"
				subtitle="Pengiriman notifikasi ke webhook ini akan berhenti segera setelah dihapus."
			>
				{deleteTarget ? (
					<div className="space-y-4">
						<div className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
							<div className="font-semibold">{deleteTarget.name}</div>
							<div className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
								{deleteTarget.webhook_masked}
							</div>
						</div>
						<div className="flex justify-end gap-2">
							<Button
								type="button"
								variant="outline"
								autoFocus
								onClick={() => setDeleteTarget(null)}
							>
								Batal
							</Button>
							<Button
								type="button"
								variant="destructive"
								disabled={deleting}
								onClick={() => void handleDeleteConfirm()}
							>
								<Trash2 aria-hidden="true" />
								{deleting ? "Menghapus..." : "Hapus Channel"}
							</Button>
						</div>
					</div>
				) : null}
			</NativeDialog>
		</div>
	);
}
