import { createFileRoute } from "@tanstack/react-router";
import { Pause, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { MonitorStatusBadge, SslBadge } from "../components/Badges";
import { ConfirmDeleteDialog } from "../components/ConfirmDeleteDialog";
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
	createMonitor,
	deleteMonitor,
	triggerMonitorCheck,
	updateMonitor,
} from "../lib/api";
import { formatRelativeTime } from "../lib/format";
import { useTelemetry } from "../lib/telemetry-context";
import { notify } from "../lib/toast";
import type { MonitorSummary } from "../lib/types";

export const Route = createFileRoute("/monitors")({ component: MonitorsPage });

function MonitorsPage() {
	const { monitors, apiKey, refreshMonitors, handleApiError } = useTelemetry();

	const [name, setName] = useState("");
	const [url, setUrl] = useState("");
	const [active, setActive] = useState(true);
	const [submitting, setSubmitting] = useState(false);
	const [checkingId, setCheckingId] = useState<number | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<MonitorSummary | null>(null);
	const [deleting, setDeleting] = useState(false);

	const nameId = useId();
	const urlId = useId();
	const activeId = useId();
	const tableTitleId = useId();

	const handleCreate = async (e: FormEvent) => {
		e.preventDefault();
		if (!name.trim() || !url.trim()) {
			notify.warning("Monitor name and URL are required", "Validation");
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
			notify.success(`Added monitor "${created.name}"`, "Monitor Created");
		} catch (err) {
			handleApiError(err, "Create Monitor Failed");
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
				`${updated.name} ${updated.active ? "resumed" : "paused"}`,
				"Monitor Updated",
			);
		} catch (err) {
			handleApiError(err, "Update Monitor Failed");
		}
	};

	const handleCheck = async (monitor: MonitorSummary) => {
		setCheckingId(monitor.id);
		try {
			const res = await triggerMonitorCheck(apiKey, monitor.id);
			if (res.type === "Uptime") {
				if (res.payload.is_up) {
					notify.success(
						`${monitor.name} is UP (HTTP ${res.payload.status}, ${res.payload.latency_ms}ms)`,
						"Probe Passed",
					);
				} else {
					notify.error(
						`${monitor.name} failed: ${res.payload.error ?? `HTTP ${res.payload.status}`}`,
						"Probe Failed",
					);
				}
			}
		} catch (err) {
			handleApiError(err, "Probe Failed");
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
			notify.success(`Removed "${deleteTarget.name}"`, "Monitor Deleted");
			setDeleteTarget(null);
		} catch (err) {
			handleApiError(err, "Delete Failed");
		} finally {
			setDeleting(false);
		}
	};

	return (
		<div className="space-y-6">
			<div>
				<h1 className="kz-page-title font-semibold tracking-tight text-foreground">
					Uptime &amp; SSL Monitors
				</h1>
				<p className="mt-1 text-xs text-muted-foreground sm:text-sm">
					Add HTTP/HTTPS endpoints, run instant probes, pause polling, or remove
					targets.
				</p>
			</div>

			<Card aria-labelledby="add-monitor-heading">
				<CardHeader className="pb-3">
					<CardTitle id="add-monitor-heading" className="text-base">
						Add Monitor Target
					</CardTitle>
					<CardDescription>
						New HTTPS endpoints are automatically probed for X.509 certificate
						expiration.
					</CardDescription>
				</CardHeader>
				<CardContent>
					<form
						onSubmit={handleCreate}
						className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12 lg:items-end"
					>
						<div className="space-y-1.5 lg:col-span-4">
							<Label htmlFor={nameId}>Display Name</Label>
							<Input
								id={nameId}
								type="text"
								required
								value={name}
								onChange={(e) => setName(e.target.value)}
								placeholder="Production API"
							/>
						</div>

						<div className="space-y-1.5 lg:col-span-5">
							<Label htmlFor={urlId}>Endpoint URL</Label>
							<Input
								id={urlId}
								type="url"
								required
								value={url}
								onChange={(e) => setUrl(e.target.value)}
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
									Active
								</Label>
							</div>

							<Button type="submit" size="sm" disabled={submitting}>
								<Plus aria-hidden="true" />
								{submitting ? "Saving..." : "Add Monitor"}
							</Button>
						</div>
					</form>
				</CardContent>
			</Card>

			<Card className="overflow-hidden">
				<CardHeader className="border-b border-border pb-3">
					<CardTitle id={tableTitleId} className="text-base">
						Configured Targets ({monitors.length})
					</CardTitle>
				</CardHeader>

				<section
					// biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable table region requires keyboard focusability
					tabIndex={0}
					aria-labelledby={tableTitleId}
					className="telemetry-table-wrap"
				>
					<table className="telemetry-table telemetry-table--stack-wide">
						<caption className="sr-only">
							Monitored endpoints and latest probe status
						</caption>
						<thead>
							<tr>
								<th scope="col">Name</th>
								<th scope="col">Target URL</th>
								<th scope="col">Status</th>
								<th scope="col">Latency</th>
								<th scope="col">Uptime (50)</th>
								<th scope="col">SSL</th>
								<th scope="col">Checked</th>
								<th scope="col">Actions</th>
							</tr>
						</thead>
						<tbody>
							{monitors.length === 0 ? (
								<tr>
									<td
										colSpan={8}
										className="py-8 text-center text-sm text-muted-foreground"
									>
										No monitors configured. Use the form above to add one.
									</td>
								</tr>
							) : (
								monitors.map((monitor) => {
									const latest = monitor.latest_check;
									return (
										<tr key={monitor.id}>
											<th
												scope="row"
												data-label="Name"
												className="font-semibold"
											>
												{monitor.name}
											</th>
											<td
												data-label="Target URL"
												className="max-w-full break-all font-mono text-xs text-muted-foreground lg:max-w-[13rem] lg:truncate"
											>
												{monitor.url}
											</td>
											<td data-label="Status">
												<MonitorStatusBadge
													active={monitor.active}
													isUp={latest ? latest.is_up : null}
												/>
											</td>
											<td data-label="Latency" className="font-mono kz-tabular">
												{latest ? `${latest.latency_ms}ms` : "—"}
											</td>
											<td
												data-label="Uptime (50)"
												className="font-mono kz-tabular"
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
												data-label="Checked"
												className="whitespace-nowrap text-xs text-muted-foreground"
											>
												{latest ? formatRelativeTime(latest.checked_at) : "—"}
											</td>
											<td data-label="Actions">
												<div className="flex flex-wrap items-center justify-end gap-1 md:justify-start">
													<Button
														type="button"
														variant="outline"
														size="sm"
														onClick={() => void handleCheck(monitor)}
														disabled={checkingId === monitor.id}
														aria-label={`Check ${monitor.name}`}
													>
														<RefreshCw
															className={
																checkingId === monitor.id ? "animate-spin" : ""
															}
															aria-hidden="true"
														/>
														Check
													</Button>
													<Button
														type="button"
														variant="ghost"
														size="icon-sm"
														onClick={() => void handleToggle(monitor)}
														aria-label={
															monitor.active
																? `Pause ${monitor.name}`
																: `Resume ${monitor.name}`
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
														className="text-[var(--down)] hover:bg-[color-mix(in_oklab,var(--down)_12%,transparent)] hover:text-[var(--down)]"
														onClick={() => setDeleteTarget(monitor)}
														aria-label={`Delete ${monitor.name}`}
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
