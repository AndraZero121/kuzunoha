import { createFileRoute } from "@tanstack/react-router";
import {
	Check,
	Download,
	Eye,
	Pencil,
	RefreshCw,
	Search,
	Ticket,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import { LogLevelBadge, TicketStatusBadge } from "../components/Badges";
import { InfoHint } from "../components/InfoHint";
import { InlineAlert } from "../components/InlineAlert";
import { NativeDialog } from "../components/NativeDialog";
import { Button } from "../components/ui/button";
import {
	Card,
	CardAction,
	CardContent,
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
import { Textarea } from "../components/ui/textarea";
import {
	ApiError,
	buildLogQueryString,
	fetchLogs,
	fetchTickets,
	updateTicket,
} from "../lib/api";
import { formatRelativeTime, formatTimestamp } from "../lib/format";
import { useTelemetry } from "../lib/telemetry-context";
import { notify } from "../lib/toast";
import type { LogRecord, TicketRecord } from "../lib/types";

export const Route = createFileRoute("/logs")({ component: LogsExplorerPage });

const LEVELS = ["ALL", "ERROR", "WARN", "INFO", "DEBUG", "TRACE"] as const;
const TICKET_STATUSES = ["ALL", "OPEN", "ACKNOWLEDGED", "RESOLVED"] as const;

function LogsExplorerPage() {
	const {
		logs: liveLogs,
		levelCounts: liveLevelCounts,
		apiKey,
		setInspectedLog,
		handleApiError,
	} = useTelemetry();

	const [tab, setTab] = useState<"logs" | "tickets">("logs");

	// Filter riwayat log
	const [level, setLevel] = useState<string>("ALL");
	const [service, setService] = useState("");
	const [ticketIdFilter, setTicketIdFilter] = useState("");
	const [traceIdFilter, setTraceIdFilter] = useState("");
	const [envFilter, setEnvFilter] = useState("");
	const [query, setQuery] = useState("");
	const [limit, setLimit] = useState("100");
	const [rows, setRows] = useState<LogRecord[]>(liveLogs);
	const [total, setTotal] = useState(liveLogs.length);
	const [levelCounts, setLevelCounts] =
		useState<Record<string, number>>(liveLevelCounts);
	const [fetchingLogs, setFetchingLogs] = useState(false);

	// Daftar tiket
	const [ticketStatus, setTicketStatus] = useState<string>("ALL");
	const [ticketQuery, setTicketQuery] = useState("");
	const [tickets, setTickets] = useState<TicketRecord[]>([]);
	const [ticketTotal, setTicketTotal] = useState(0);
	const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
	const [fetchingTickets, setFetchingTickets] = useState(false);

	// Dialog edit tiket
	const [editingTicket, setEditingTicket] = useState<TicketRecord | null>(null);
	const [editStatus, setEditStatus] = useState("OPEN");
	const [editNotes, setEditNotes] = useState("");
	const [savingTicket, setSavingTicket] = useState(false);
	const [ticketEditError, setTicketEditError] = useState<string | null>(null);

	const serviceId = useId();
	const ticketFieldId = useId();
	const traceFieldId = useId();
	const envFieldId = useId();
	const queryId = useId();
	const limitId = useId();
	const tableTitleId = useId();
	const ticketsTitleId = useId();
	const ticketSearchId = useId();
	const editStatusId = useId();
	const editNotesId = useId();

	const runLogsQuery = useCallback(async () => {
		setFetchingLogs(true);
		try {
			const res = await fetchLogs({
				limit: Number(limit),
				level,
				service: service.trim() || undefined,
				ticket_id: ticketIdFilter.trim() || undefined,
				trace_id: traceIdFilter.trim() || undefined,
				environment: envFilter.trim() || undefined,
				q: query.trim() || undefined,
			});
			setRows(res.logs);
			setTotal(res.total);
			setLevelCounts(res.level_counts);
		} catch (err) {
			handleApiError(err, "Gagal Memuat Log");
		} finally {
			setFetchingLogs(false);
		}
	}, [
		limit,
		level,
		service,
		ticketIdFilter,
		traceIdFilter,
		envFilter,
		query,
		handleApiError,
	]);

	const runTicketsQuery = useCallback(async () => {
		setFetchingTickets(true);
		try {
			const res = await fetchTickets({
				limit: 100,
				status: ticketStatus,
				q: ticketQuery.trim() || undefined,
			});
			setTickets(res.tickets);
			setTicketTotal(res.total);
			setStatusCounts(res.status_counts);
		} catch (err) {
			handleApiError(err, "Gagal Memuat Tiket Insiden");
		} finally {
			setFetchingTickets(false);
		}
	}, [ticketStatus, ticketQuery, handleApiError]);

	useEffect(() => {
		void runLogsQuery();
	}, [runLogsQuery]);

	useEffect(() => {
		void runTicketsQuery();
	}, [runTicketsQuery]);

	const handleLogsSubmit = (e: FormEvent) => {
		e.preventDefault();
		void runLogsQuery();
	};

	const handleTicketsSubmit = (e: FormEvent) => {
		e.preventDefault();
		void runTicketsQuery();
	};

	const openTicketEditor = (ticket: TicketRecord) => {
		setEditingTicket(ticket);
		setEditStatus(ticket.status);
		setEditNotes(ticket.notes ?? "");
		setTicketEditError(null);
	};

	const handleSaveTicket = async (e: FormEvent) => {
		e.preventDefault();
		if (!editingTicket) {
			return;
		}
		setTicketEditError(null);
		setSavingTicket(true);
		try {
			const updated = await updateTicket(apiKey, editingTicket.ticket_id, {
				status: editStatus,
				notes: editNotes,
			});
			setTickets((prev) =>
				prev.map((t) => (t.ticket_id === updated.ticket_id ? updated : t)),
			);
			setEditingTicket(null);
			await runTicketsQuery();
			notify.success(
				`${updated.ticket_id} diubah menjadi ${updated.status}`,
				"Tiket Diperbarui",
			);
		} catch (err) {
			if (err instanceof ApiError) {
				setTicketEditError(err.message);
			} else {
				setTicketEditError(
					err instanceof Error
						? err.message
						: "Gagal menyimpan pembaruan tiket.",
				);
			}
		} finally {
			setSavingTicket(false);
		}
	};

	const handleQuickResolve = async (ticket: TicketRecord) => {
		try {
			await updateTicket(apiKey, ticket.ticket_id, { status: "RESOLVED" });
			await runTicketsQuery();
			notify.success(`${ticket.ticket_id} diselesaikan`, "Tiket Selesai");
		} catch (err) {
			handleApiError(err, "Gagal Menyelesaikan Tiket");
		}
	};

	const inspectTicketLogs = (ticketId: string) => {
		setTicketIdFilter(ticketId);
		setTab("logs");
	};

	const buildExportHref = (format: "ndjson" | "csv") => {
		const qs = buildLogQueryString({
			limit: 1000,
			level,
			service: service.trim() || undefined,
			ticket_id: ticketIdFilter.trim() || undefined,
			trace_id: traceIdFilter.trim() || undefined,
			environment: envFilter.trim() || undefined,
			q: query.trim() || undefined,
			format,
		});
		return `/api/v1/logs/export?${qs}`;
	};

	const openTicketsCount =
		(statusCounts.OPEN ?? 0) + (statusCounts.ACKNOWLEDGED ?? 0);

	return (
		<div className="space-y-6">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
				<div>
					<h1 className="kz-page-title font-semibold tracking-tight text-foreground">
						Riwayat Log &amp; Tiket Insiden
					</h1>
					<p className="mt-1 text-xs text-muted-foreground sm:text-sm">
						Telusuri log persisten di SQLite berdasarkan Ticket ID, Trace ID,
						dan environment, serta kelola status penanganan insiden.
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<div className="inline-flex rounded-lg border border-border bg-card p-1">
						<button
							type="button"
							onClick={() => setTab("logs")}
							className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
								tab === "logs"
									? "bg-primary text-primary-foreground shadow-xs"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							Eksplorasi Log
						</button>
						<button
							type="button"
							onClick={() => setTab("tickets")}
							className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
								tab === "tickets"
									? "bg-primary text-primary-foreground shadow-xs"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							<Ticket className="size-3.5" aria-hidden="true" />
							<span>Tiket Insiden</span>
							<span
								className={`kz-count-pill ${
									tab === "tickets"
										? "bg-background/20 text-primary-foreground"
										: "bg-muted text-muted-foreground"
								}`}
							>
								{openTicketsCount}
							</span>
						</button>
					</div>

					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() =>
							void (tab === "logs" ? runLogsQuery() : runTicketsQuery())
						}
						disabled={tab === "logs" ? fetchingLogs : fetchingTickets}
					>
						<RefreshCw
							className={
								(tab === "logs" ? fetchingLogs : fetchingTickets)
									? "animate-spin"
									: ""
							}
							aria-hidden="true"
						/>
						Muat Ulang DB
					</Button>
				</div>
			</div>

			{tab === "logs" ? (
				<>
					<Card>
						<CardContent className="space-y-4 pt-5">
							<div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center">
								{LEVELS.map((lvl) => {
									const count =
										lvl === "ALL"
											? Object.values(levelCounts).reduce((a, b) => a + b, 0)
											: (levelCounts[lvl] ?? 0);
									const active = level === lvl;
									return (
										<Button
											key={lvl}
											type="button"
											size="sm"
											variant={active ? "default" : "outline"}
											onClick={() => setLevel(lvl)}
											className="justify-between gap-2 px-2.5 leading-none sm:justify-center"
										>
											<span className="leading-none">{lvl}</span>
											<span
												className={`kz-count-pill ${
													active
														? "bg-background/20 text-primary-foreground"
														: "bg-muted text-muted-foreground"
												}`}
											>
												{count}
											</span>
										</Button>
									);
								})}
							</div>

							<form
								onSubmit={handleLogsSubmit}
								className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end"
							>
								<div className="space-y-1.5 lg:col-span-2">
									<Label htmlFor={serviceId}>Service</Label>
									<Input
										id={serviceId}
										type="text"
										autoCorrect="off"
										autoCapitalize="none"
										spellCheck={false}
										value={service}
										onChange={(e) => setService(e.target.value)}
										placeholder="auth-api"
									/>
								</div>

								<div className="space-y-1.5 lg:col-span-2">
									<div className="flex items-center gap-1">
										<Label htmlFor={ticketFieldId}>Ticket ID</Label>
										<InfoHint
											label="Penjelasan pencarian Ticket ID"
											title="Filter Tiket Insiden"
											description="Masukkan nomor tiket (misal KZN-20261129-...) atau klik badge Ticket ID di tabel untuk melihat seluruh log yang terkait."
										/>
									</div>
									<Input
										id={ticketFieldId}
										type="text"
										autoCorrect="off"
										autoCapitalize="none"
										spellCheck={false}
										value={ticketIdFilter}
										onChange={(e) => setTicketIdFilter(e.target.value)}
										placeholder="KZN-..."
										className="font-mono text-xs"
									/>
								</div>

								<div className="space-y-1.5 lg:col-span-2">
									<Label htmlFor={traceFieldId}>Trace ID</Label>
									<Input
										id={traceFieldId}
										type="text"
										autoCorrect="off"
										autoCapitalize="none"
										spellCheck={false}
										value={traceIdFilter}
										onChange={(e) => setTraceIdFilter(e.target.value)}
										placeholder="req-..."
										className="font-mono text-xs"
									/>
								</div>

								<div className="space-y-1.5 lg:col-span-2">
									<Label htmlFor={envFieldId}>Environment</Label>
									<Input
										id={envFieldId}
										type="text"
										autoCorrect="off"
										autoCapitalize="none"
										spellCheck={false}
										value={envFilter}
										onChange={(e) => setEnvFilter(e.target.value)}
										placeholder="prod"
									/>
								</div>

								<div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
									<Label htmlFor={queryId}>Pencarian Kata Kunci</Label>
									<div className="flex flex-wrap gap-2">
										<div className="relative min-w-40 flex-1">
											<Search
												className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
												aria-hidden="true"
											/>
											<Input
												id={queryId}
												type="search"
												value={query}
												onChange={(e) => setQuery(e.target.value)}
												placeholder="pesan, tiket, trace..."
												className="pl-9"
											/>
										</div>
										<div className="w-28">
											<Label htmlFor={limitId} className="sr-only">
												Batas baris
											</Label>
											<Select value={limit} onValueChange={setLimit}>
												<SelectTrigger id={limitId}>
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="50">50 baris</SelectItem>
													<SelectItem value="100">100 baris</SelectItem>
													<SelectItem value="250">250 baris</SelectItem>
													<SelectItem value="500">500 baris</SelectItem>
												</SelectContent>
											</Select>
										</div>
										<Button type="submit">Cari</Button>
									</div>
								</div>
							</form>
						</CardContent>
					</Card>

					<Card className="overflow-hidden">
						<CardHeader className="border-b border-border pb-3">
							<div className="flex items-center gap-1.5">
								<CardTitle id={tableTitleId} className="text-base">
									Log Ditemukan ({total.toLocaleString()})
								</CardTitle>
								<InfoHint
									label="Penjelasan ekspor dan retensi log"
									title="Ekspor & Retensi SQLite"
									description="Unduh hasil filter hingga 1000 baris dalam format NDJSON atau CSV. Log yang terhubung ke tiket belum selesai tidak ikut terhapus otomatis."
								/>
							</div>
							<CardAction className="flex flex-wrap items-center gap-2">
								<span className="hidden text-xs text-muted-foreground sm:inline">
									Menampilkan {rows.length} baris terbaru
								</span>
								<Button variant="outline" size="sm" asChild>
									<a href={buildExportHref("ndjson")} download>
										<Download aria-hidden="true" />
										NDJSON
									</a>
								</Button>
								<Button variant="outline" size="sm" asChild>
									<a href={buildExportHref("csv")} download>
										<Download aria-hidden="true" />
										CSV
									</a>
								</Button>
							</CardAction>
						</CardHeader>

						<section
							// biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable table region requires keyboard focusability
							tabIndex={0}
							aria-labelledby={tableTitleId}
							className="telemetry-table-wrap"
						>
							<table className="telemetry-table telemetry-table--stack-wide">
								<caption className="sr-only">Log telemetri tersimpan</caption>
								<thead>
									<tr>
										<th scope="col">Waktu</th>
										<th scope="col">Level</th>
										<th scope="col">Service</th>
										<th scope="col">Ticket ID</th>
										<th scope="col">Pesan</th>
										<th scope="col">Detail</th>
									</tr>
								</thead>
								<tbody>
									{rows.length === 0 ? (
										<tr>
											<td
												colSpan={6}
												className="py-8 text-center text-sm text-muted-foreground"
											>
												Tidak ada log yang sesuai dengan filter pencarian.
											</td>
										</tr>
									) : (
										rows.map((log) => (
											<tr key={log.id}>
												<th
													scope="row"
													data-label="Waktu"
													className="font-mono text-xs font-normal whitespace-nowrap text-muted-foreground kz-tabular"
												>
													{formatTimestamp(log.created_at)}
												</th>
												<td data-label="Level">
													<LogLevelBadge level={log.level} />
												</td>
												<td data-label="Service">
													<div className="flex flex-wrap items-center gap-1">
														<span className="whitespace-nowrap rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-xs">
															{log.service}
														</span>
														{log.environment ? (
															<span className="font-mono text-[11px] text-muted-foreground">
																{log.environment}
															</span>
														) : null}
													</div>
												</td>
												<td data-label="Ticket ID">
													{log.ticket_id ? (
														<button
															type="button"
															onClick={() =>
																setTicketIdFilter(log.ticket_id ?? "")
															}
															className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded border border-[var(--warn)]/40 bg-[var(--warn)]/10 px-2 py-0.5 font-mono text-[11px] text-foreground hover:bg-[var(--warn)]/20"
															title="Klik untuk menyaring log dengan Ticket ID ini"
														>
															<Ticket
																className="size-3 shrink-0"
																aria-hidden="true"
															/>
															{log.ticket_id}
														</button>
													) : (
														<span className="text-xs text-muted-foreground">
															—
														</span>
													)}
												</td>
												<td
													data-label="Pesan"
													className="max-w-full break-words md:max-w-md md:truncate"
												>
													{log.message}
												</td>
												<td data-label="Detail">
													<Button
														type="button"
														variant="outline"
														size="sm"
														onClick={() => setInspectedLog(log)}
														aria-label={`Lihat detail log ${log.id}`}
													>
														<Eye aria-hidden="true" />
														Detail
													</Button>
												</td>
											</tr>
										))
									)}
								</tbody>
							</table>
						</section>
					</Card>
				</>
			) : (
				<>
					<Card>
						<CardContent className="space-y-4 pt-5">
							<div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
								{TICKET_STATUSES.map((st) => {
									const count =
										st === "ALL"
											? Object.values(statusCounts).reduce((a, b) => a + b, 0)
											: (statusCounts[st] ?? 0);
									const active = ticketStatus === st;
									return (
										<Button
											key={st}
											type="button"
											size="sm"
											variant={active ? "default" : "outline"}
											onClick={() => setTicketStatus(st)}
											className="justify-between gap-2 px-2.5 leading-none sm:justify-center"
										>
											<span className="leading-none">{st}</span>
											<span
												className={`kz-count-pill ${
													active
														? "bg-background/20 text-primary-foreground"
														: "bg-muted text-muted-foreground"
												}`}
											>
												{count}
											</span>
										</Button>
									);
								})}
							</div>

							<form
								onSubmit={handleTicketsSubmit}
								className="flex flex-col gap-2 sm:flex-row sm:items-end"
							>
								<div className="flex-1 space-y-1.5">
									<Label htmlFor={ticketSearchId}>
										Cari Ticket ID, Nama Service, atau Ringkasan Error
									</Label>
									<div className="relative">
										<Search
											className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
											aria-hidden="true"
										/>
										<Input
											id={ticketSearchId}
											type="search"
											value={ticketQuery}
											onChange={(e) => setTicketQuery(e.target.value)}
											placeholder="KZN-20261129, auth-api, database..."
											className="pl-9"
										/>
									</div>
								</div>
								<Button type="submit">Filter Tiket</Button>
							</form>
						</CardContent>
					</Card>

					<Card className="overflow-hidden">
						<CardHeader className="border-b border-border pb-3">
							<div className="flex items-center gap-1.5">
								<CardTitle id={ticketsTitleId} className="text-base">
									Daftar Tiket Insiden ({ticketTotal})
								</CardTitle>
								<InfoHint
									label="Penjelasan siklus hidup tiket insiden"
									title="Auto-Tiket & Reopen Otomatis"
									description="Setiap log ERROR/FATAL tanpa Ticket ID membuat tiket baru (OPEN). Jika tiket RESOLVED kembali menerima error berulang, statusnya terbuka kembali otomatis."
								/>
							</div>
							<CardAction>
								<span className="text-xs text-muted-foreground">
									Dibuka otomatis saat ERROR / FATAL
								</span>
							</CardAction>
						</CardHeader>

						<section
							// biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable table region requires keyboard focusability
							tabIndex={0}
							aria-labelledby={ticketsTitleId}
							className="telemetry-table-wrap"
						>
							<table className="telemetry-table telemetry-table--stack-wide">
								<caption className="sr-only">Tiket insiden telemetri</caption>
								<thead>
									<tr>
										<th scope="col">Ticket ID</th>
										<th scope="col">Status</th>
										<th scope="col">Level</th>
										<th scope="col">Service</th>
										<th scope="col">Hit</th>
										<th scope="col">Ringkasan</th>
										<th scope="col">Diperbarui</th>
										<th scope="col">Aksi</th>
									</tr>
								</thead>
								<tbody>
									{tickets.length === 0 ? (
										<tr>
											<td
												colSpan={8}
												className="py-8 text-center text-sm text-muted-foreground"
											>
												Belum ada tiket insiden yang tercatat.
											</td>
										</tr>
									) : (
										tickets.map((t) => (
											<tr key={t.ticket_id}>
												<th
													scope="row"
													data-label="Ticket ID"
													className="font-mono text-xs font-semibold whitespace-nowrap"
												>
													{t.ticket_id}
												</th>
												<td data-label="Status">
													<TicketStatusBadge status={t.status} />
												</td>
												<td data-label="Level">
													<LogLevelBadge level={t.severity} />
												</td>
												<td data-label="Service">
													<span className="whitespace-nowrap rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-xs">
														{t.service}
													</span>
												</td>
												<td
													data-label="Hit"
													className="font-mono text-xs kz-tabular"
												>
													{t.hit_count}
												</td>
												<td
													data-label="Ringkasan"
													className="max-w-full break-words text-xs md:max-w-xs"
												>
													<div className="font-medium text-foreground">
														{t.title}
													</div>
													{t.notes ? (
														<div className="mt-0.5 text-[11px] text-muted-foreground">
															Catatan: {t.notes}
														</div>
													) : null}
												</td>
												<td
													data-label="Diperbarui"
													className="whitespace-nowrap text-xs text-muted-foreground"
												>
													{formatRelativeTime(t.updated_at)}
												</td>
												<td data-label="Aksi">
													<div className="flex flex-nowrap items-center justify-end gap-1 md:justify-start">
														<Button
															type="button"
															variant="outline"
															size="sm"
															onClick={() => inspectTicketLogs(t.ticket_id)}
														>
															<Eye aria-hidden="true" />
															Log
														</Button>
														<Button
															type="button"
															variant="outline"
															size="sm"
															onClick={() => openTicketEditor(t)}
														>
															<Pencil aria-hidden="true" />
															Ubah
														</Button>
														{t.status !== "RESOLVED" ? (
															<Button
																type="button"
																variant="ghost"
																size="icon-sm"
																onClick={() => void handleQuickResolve(t)}
																aria-label={`Tandai selesai ${t.ticket_id}`}
																title="Tandai Selesai (Resolved)"
															>
																<Check aria-hidden="true" />
															</Button>
														) : null}
													</div>
												</td>
											</tr>
										))
									)}
								</tbody>
							</table>
						</section>
					</Card>
				</>
			)}

			<NativeDialog
				open={editingTicket !== null}
				onClose={() => setEditingTicket(null)}
				title={
					editingTicket
						? `Kelola Tiket ${editingTicket.ticket_id}`
						: "Kelola Tiket"
				}
				subtitle={
					editingTicket
						? `${editingTicket.service} · ${editingTicket.title}`
						: undefined
				}
			>
				{editingTicket ? (
					<form onSubmit={handleSaveTicket} className="space-y-4">
						{ticketEditError ? (
							<InlineAlert
								variant="error"
								title="Gagal Menyimpan Tiket"
								message={ticketEditError}
							/>
						) : null}

						<div className="space-y-1.5">
							<Label htmlFor={editStatusId}>Status Penanganan Insiden</Label>
							<Select value={editStatus} onValueChange={setEditStatus}>
								<SelectTrigger id={editStatusId}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="OPEN">OPEN (Belum ditangani)</SelectItem>
									<SelectItem value="ACKNOWLEDGED">
										ACKNOWLEDGED (Sedang diinvestigasi)
									</SelectItem>
									<SelectItem value="RESOLVED">
										RESOLVED (Sudah diselesaikan)
									</SelectItem>
								</SelectContent>
							</Select>
						</div>

						<div className="space-y-1.5">
							<Label htmlFor={editNotesId}>Catatan Investigasi</Label>
							<Textarea
								id={editNotesId}
								value={editNotes}
								onChange={(e) => setEditNotes(e.target.value)}
								placeholder="Akar masalah, langkah mitigasi, atau tautan PR perbaikan..."
							/>
						</div>

						<div className="flex justify-end gap-2">
							<Button
								type="button"
								variant="outline"
								onClick={() => setEditingTicket(null)}
							>
								Batal
							</Button>
							<Button type="submit" disabled={savingTicket}>
								{savingTicket ? "Menyimpan..." : "Simpan Perubahan"}
							</Button>
						</div>
					</form>
				) : null}
			</NativeDialog>
		</div>
	);
}
