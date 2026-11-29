import { createFileRoute } from "@tanstack/react-router";
import { Pause, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { type FormEvent, useId, useMemo, useState } from "react";
import { MonitorStatusBadge, SslBadge } from "../components/Badges";
import { ConfirmDeleteDialog } from "../components/ConfirmDeleteDialog";
import { InfoHint } from "../components/InfoHint";
import { InlineAlert } from "../components/InlineAlert";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Switch } from "../components/ui/switch";
import {
	ApiError,
	createMonitor,
	deleteMonitor,
	triggerMonitorCheck,
	updateMonitor,
} from "../lib/api";
import { formatRelativeTime, formatTimestamp } from "../lib/format";
import { useTelemetry } from "../lib/telemetry-context";
import { notify } from "../lib/toast";
import type { MonitorSummary } from "../lib/types";

export const Route = createFileRoute("/monitors")({ component: MonitorsPage });

function MonitorsPage() {
	const {
		monitors,
		apiKey,
		refreshMonitors,
		handleApiError,
		setApiKeyDialogOpen,
	} = useTelemetry();

	const [name, setName] = useState("");
	const [url, setUrl] = useState("");
	const [active, setActive] = useState(true);
	const [submitting, setSubmitting] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);
	const [checkingId, setCheckingId] = useState<number | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<MonitorSummary | null>(null);
	const [deleting, setDeleting] = useState(false);

	const nameId = useId();
	const urlId = useId();
	const activeId = useId();
	const tableTitleId = useId();

	const summary = useMemo(() => {
		const up = monitors.filter(
			(m) => m.active && m.latest_check?.is_up === true,
		).length;
		const down = monitors.filter(
			(m) => m.active && m.latest_check?.is_up === false,
		).length;
		const sslWarn = monitors.filter(
			(m) =>
				m.latest_check?.ssl_days_remaining !== null &&
				m.latest_check?.ssl_days_remaining !== undefined &&
				m.latest_check.ssl_days_remaining <= 14,
		).length;
		return { total: monitors.length, up, down, sslWarn };
	}, [monitors]);

	const handleCreate = async (e: FormEvent) => {
		e.preventDefault();
		setFormError(null);

		if (!name.trim() || !url.trim()) {
			setFormError("Nama target dan URL endpoint wajib diisi.");
			return;
		}

		setSubmitting(true);
		try {
			const created = await createMonitor(apiKey, {
				name: name.trim(),
				url: url.trim(),
				active,
			});
			setName("");
			setUrl("");
			setActive(true);
			await refreshMonitors();
			notify.success(
				`Target monitor "${created.name}" berhasil ditambahkan`,
				"Monitor Ditambahkan",
			);
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				setFormError(
					"INGEST_API_KEY tidak valid atau belum terhubung. Periksa koneksi API Key.",
				);
			} else if (err instanceof ApiError) {
				setFormError(err.message);
			} else {
				handleApiError(err, "Gagal Menambah Monitor");
			}
		} finally {
			setSubmitting(false);
		}
	};

	const handleToggle = async (monitor: MonitorSummary) => {
		try {
			const updated = await updateMonitor(apiKey, monitor.id, {
				active: !monitor.active,
			});
			await refreshMonitors();
			notify.info(
				`${updated.name} ${updated.active ? "kini aktif dipantau" : "dijeda"}`,
				"Monitor Diperbarui",
			);
		} catch (err) {
			handleApiError(err, "Gagal Memperbarui Monitor");
		}
	};

	const handleCheck = async (monitor: MonitorSummary) => {
		setCheckingId(monitor.id);
		try {
			const res = await triggerMonitorCheck(apiKey, monitor.id);
			if (res.type === "Uptime") {
				if (res.payload.is_up) {
					notify.success(
						`${monitor.name} sehat (HTTP ${res.payload.status}, ${res.payload.latency_ms}ms)`,
						"Probe Sukses",
					);
				} else {
					notify.error(
						`${monitor.name} gagal: ${res.payload.error ?? `HTTP ${res.payload.status}`}`,
						"Probe Gagal",
					);
				}
			}
		} catch (err) {
			handleApiError(err, "Probe Gagal");
		} finally {
			setCheckingId(null);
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
				`Monitor "${deleteTarget.name}" telah dihapus`,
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
						Monitor Uptime &amp; Sertifikat SSL
					</h1>
					<p className="mt-1 text-xs text-muted-foreground sm:text-sm">
						Tambahkan endpoint HTTP/HTTPS untuk dipantau setiap 30 detik,
						jalankan pengecekan manual instan, atau jeda target pemeliharaan.
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<Badge variant="outline" className="font-mono kz-tabular">
						Total: {summary.total}
					</Badge>
					<Badge variant="success" className="font-mono kz-tabular">
						UP: {summary.up}
					</Badge>
					{summary.down > 0 ? (
						<Badge variant="destructive" className="font-mono kz-tabular">
							DOWN: {summary.down}
						</Badge>
					) : null}
					{summary.sslWarn > 0 ? (
						<Badge variant="warning" className="font-mono kz-tabular">
							SSL &le;14h: {summary.sslWarn}
						</Badge>
					) : null}
				</div>
			</div>

			<Card aria-labelledby="add-monitor-heading">
				<CardHeader className="pb-3">
					<div className="flex items-center gap-1.5">
						<CardTitle id="add-monitor-heading" className="text-base">
							Tambah Target Monitor Baru
						</CardTitle>
						<InfoHint
							label="Info tentang penambahan target monitor"
							title="Pemeriksaan HTTP & TLS"
							description="Endpoint HTTPS otomatis diperiksa sertifikat X.509-nya. Target lokal (localhost/127.0.0.1) otomatis melewati proxy sistem agar langsung terhubung."
						/>
					</div>
					<CardDescription>
						Endpoint yang ditambahkan langsung aktif dan mulai diprobe oleh
						worker latar belakang.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					{formError ? (
						<InlineAlert
							variant="error"
							title="Tidak Dapat Menyimpan Monitor"
							message={formError}
							action={
								<Button
									type="button"
									size="sm"
									variant="outline"
									onClick={() => setApiKeyDialogOpen(true)}
								>
									Periksa API Key
								</Button>
							}
						/>
					) : null}

					<form
						onSubmit={handleCreate}
						className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12 lg:items-end"
					>
						<div className="space-y-1.5 lg:col-span-4">
							<Label htmlFor={nameId}>Nama Tampilan</Label>
							<Input
								id={nameId}
								type="text"
								required
								value={name}
								onChange={(e) => {
									setName(e.target.value);
									setFormError(null);
								}}
								placeholder="API Produksi / Auth Gateway"
							/>
						</div>

						<div className="space-y-1.5 lg:col-span-5">
							<Label htmlFor={urlId}>URL Endpoint (HTTP/HTTPS)</Label>
							<Input
								id={urlId}
								type="url"
								required
								autoCorrect="off"
								autoCapitalize="none"
								spellCheck={false}
								value={url}
								onChange={(e) => {
									setUrl(e.target.value);
									setFormError(null);
								}}
								placeholder="https://api.example.com/health"
								className="font-mono text-xs"
							/>
						</div>

						<div className="flex items-center justify-between gap-4 sm:col-span-2 lg:col-span-3 lg:justify-end">
							<div className="flex items-center gap-2">
								<Switch
									id={activeId}
									checked={active}
									onCheckedChange={setActive}
								/>
								<Label htmlFor={activeId} className="cursor-pointer">
									Langsung Aktif
								</Label>
							</div>

							<Button type="submit" size="sm" disabled={submitting}>
								<Plus aria-hidden="true" />
								{submitting ? "Menyimpan..." : "Tambah Target"}
							</Button>
						</div>
					</form>
				</CardContent>
			</Card>

			<Card className="overflow-hidden">
				<CardHeader className="border-b border-border pb-3">
					<div className="flex items-center gap-1.5">
						<CardTitle id={tableTitleId} className="text-base">
							Daftar Target Terkonfigurasi ({monitors.length})
						</CardTitle>
						<InfoHint
							label="Penjelasan kolom tabel monitor"
							title="Riwayat & Statistik Target"
							description="Kolom Pulse menampilkan 12 probe terakhir secara berurutan dari kiri ke kanan, disertai rata-rata latensi dan persentase uptime dari 50 sampel terakhir."
						/>
					</div>
				</CardHeader>

				<section
					// biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable table region requires keyboard focusability
					tabIndex={0}
					aria-labelledby={tableTitleId}
					className="telemetry-table-wrap"
				>
					<table className="telemetry-table telemetry-table--stack-wide">
						<caption className="sr-only">
							Daftar endpoint yang dipantau beserta hasil probe terakhir
						</caption>
						<thead>
							<tr>
								<th scope="col">Target</th>
								<th scope="col">URL</th>
								<th scope="col">Status</th>
								<th scope="col">Pulse (12)</th>
								<th scope="col">Latensi</th>
								<th scope="col">Uptime (50)</th>
								<th scope="col">SSL</th>
								<th scope="col">Terakhir Dicek</th>
								<th scope="col">Aksi</th>
							</tr>
						</thead>
						<tbody>
							{monitors.length === 0 ? (
								<tr>
									<td
										colSpan={9}
										className="py-8 text-center text-sm text-muted-foreground"
									>
										Belum ada target monitor. Gunakan form di atas untuk
										menambahkan endpoint baru.
									</td>
								</tr>
							) : (
								monitors.map((monitor) => {
									const latest = monitor.latest_check;
									const recentTwelve = monitor.recent_checks.slice(-12);
									return (
										<tr key={monitor.id}>
											<th
												scope="row"
												data-label="Target"
												className="font-semibold whitespace-nowrap"
											>
												{monitor.name}
											</th>
											<td
												data-label="URL"
												className="max-w-56 truncate font-mono text-xs text-muted-foreground"
											>
												<a
													href={monitor.url}
													target="_blank"
													rel="noreferrer"
													className="hover:text-foreground hover:underline"
												>
													{monitor.url}
												</a>
											</td>
											<td data-label="Status">
												<MonitorStatusBadge
													active={monitor.active}
													isUp={latest ? latest.is_up : null}
												/>
											</td>
											<td data-label="Pulse">
												{recentTwelve.length === 0 ? (
													<span className="text-xs text-muted-foreground">
														—
													</span>
												) : (
													<div className="inline-flex h-4 items-center gap-0.5">
														{recentTwelve.map((c) => (
															<span
																key={c.id}
																title={`${c.is_up ? "UP" : "DOWN"} · HTTP ${c.status_code || "ERR"} · ${c.latency_ms}ms · ${formatTimestamp(c.checked_at)}`}
																className={`h-3.5 w-1.5 rounded-[1px] ${
																	!c.is_up
																		? "bg-[var(--down)]"
																		: c.latency_ms >= 800
																			? "bg-[var(--warn)]"
																			: "bg-[var(--up)]"
																}`}
															/>
														))}
													</div>
												)}
											</td>
											<td
												data-label="Latensi"
												className="font-mono text-xs whitespace-nowrap kz-tabular"
											>
												{latest ? (
													<span>
														{latest.latency_ms}ms{" "}
														<span className="text-muted-foreground">
															({latest.status_code || "ERR"})
														</span>
													</span>
												) : (
													"—"
												)}
											</td>
											<td
												data-label="Uptime"
												className="font-mono text-xs kz-tabular"
											>
												{monitor.uptime_pct !== null
													? `${monitor.uptime_pct}%`
													: "—"}
											</td>
											<td data-label="SSL">
												<SslBadge
													days={latest ? latest.ssl_days_remaining : null}
												/>
											</td>
											<td
												data-label="Terakhir Dicek"
												className="whitespace-nowrap text-xs text-muted-foreground"
												title={
													latest
														? formatTimestamp(latest.checked_at)
														: undefined
												}
											>
												{latest
													? formatRelativeTime(latest.checked_at)
													: "Belum"}
											</td>
											<td data-label="Aksi">
												<div className="flex flex-nowrap items-center justify-end gap-1 md:justify-start">
													<Button
														type="button"
														variant="outline"
														size="sm"
														onClick={() => void handleCheck(monitor)}
														disabled={checkingId === monitor.id}
													>
														<RefreshCw
															className={
																checkingId === monitor.id ? "animate-spin" : ""
															}
															aria-hidden="true"
														/>
														Cek
													</Button>
													<Button
														type="button"
														variant="ghost"
														size="icon-sm"
														onClick={() => void handleToggle(monitor)}
														aria-label={
															monitor.active
																? `Jeda ${monitor.name}`
																: `Aktifkan ${monitor.name}`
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
														className="text-[var(--down)]"
														onClick={() => setDeleteTarget(monitor)}
														aria-label={`Hapus ${monitor.name}`}
													>
														<Trash2 aria-hidden="true" />
													</Button>
												</div>
											</td>
										</tr>
									);
								})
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
