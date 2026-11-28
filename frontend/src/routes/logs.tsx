import { createFileRoute } from "@tanstack/react-router";
import { Eye, RefreshCw, Search } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import { LogLevelBadge } from "../components/Badges";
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
import { fetchLogs } from "../lib/api";
import { formatTimestamp } from "../lib/format";
import { useTelemetry } from "../lib/telemetry-context";
import type { LogRecord } from "../lib/types";

export const Route = createFileRoute("/logs")({ component: LogsExplorerPage });

const LEVELS = ["ALL", "ERROR", "WARN", "INFO", "DEBUG", "TRACE"] as const;

function LogsExplorerPage() {
	const {
		logs: liveLogs,
		levelCounts: liveLevelCounts,
		setInspectedLog,
		handleApiError,
	} = useTelemetry();

	const [level, setLevel] = useState<string>("ALL");
	const [service, setService] = useState("");
	const [query, setQuery] = useState("");
	const [limit, setLimit] = useState("100");
	const [rows, setRows] = useState<LogRecord[]>(liveLogs);
	const [total, setTotal] = useState(liveLogs.length);
	const [levelCounts, setLevelCounts] =
		useState<Record<string, number>>(liveLevelCounts);
	const [fetching, setFetching] = useState(false);

	const serviceId = useId();
	const queryId = useId();
	const limitId = useId();
	const tableTitleId = useId();

	const runQuery = useCallback(async () => {
		setFetching(true);
		try {
			const res = await fetchLogs({
				limit: Number(limit),
				level,
				service: service.trim() || undefined,
				q: query.trim() || undefined,
			});
			setRows(res.logs);
			setTotal(res.total);
			setLevelCounts(res.level_counts);
		} catch (err) {
			handleApiError(err, "Failed to Query Logs");
		} finally {
			setFetching(false);
		}
	}, [limit, level, service, query, handleApiError]);

	useEffect(() => {
		void runQuery();
	}, [runQuery]);

	const handleSearchSubmit = (e: FormEvent) => {
		e.preventDefault();
		void runQuery();
	};

	return (
		<div className="space-y-6">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
				<div>
					<h1 className="kz-page-title font-semibold tracking-tight text-foreground">
						Log Explorer
					</h1>
					<p className="mt-1 text-xs text-muted-foreground sm:text-sm">
						Query persisted SQLite logs across services, severity levels, and
						JSON metadata.
					</p>
				</div>

				<Button
					type="button"
					variant="outline"
					size="sm"
					onClick={() => void runQuery()}
					disabled={fetching}
					className="self-start sm:self-auto"
				>
					<RefreshCw
						className={fetching ? "animate-spin" : ""}
						aria-hidden="true"
					/>
					Refresh from DB
				</Button>
			</div>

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
						onSubmit={handleSearchSubmit}
						className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end"
					>
						<div className="space-y-1.5 lg:col-span-4">
							<Label htmlFor={serviceId}>Service (exact match)</Label>
							<Input
								id={serviceId}
								type="text"
								value={service}
								onChange={(e) => setService(e.target.value)}
								placeholder="e.g. auth-api"
							/>
						</div>

						<div className="space-y-1.5 lg:col-span-5">
							<Label htmlFor={queryId}>Search message or metadata</Label>
							<div className="relative">
								<Search
									className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
									aria-hidden="true"
								/>
								<Input
									id={queryId}
									type="search"
									value={query}
									onChange={(e) => setQuery(e.target.value)}
									placeholder="timeout, user_id, error code..."
									className="pl-9"
								/>
							</div>
						</div>

						<div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3">
							<div className="flex-1 space-y-1.5">
								<Label htmlFor={limitId}>Limit</Label>
								<Select value={limit} onValueChange={setLimit}>
									<SelectTrigger id={limitId}>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="50">50 rows</SelectItem>
										<SelectItem value="100">100 rows</SelectItem>
										<SelectItem value="250">250 rows</SelectItem>
										<SelectItem value="500">500 rows</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<Button type="submit">Search</Button>
						</div>
					</form>
				</CardContent>
			</Card>

			<Card className="overflow-hidden">
				<CardHeader className="border-b border-border pb-3">
					<CardTitle id={tableTitleId} className="text-base">
						Matching Logs ({total.toLocaleString()})
					</CardTitle>
					<CardAction>
						<span className="text-xs text-muted-foreground">
							Showing {rows.length} latest rows
						</span>
					</CardAction>
				</CardHeader>

				<section
					// biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable table region requires keyboard focusability
					tabIndex={0}
					aria-labelledby={tableTitleId}
					className="telemetry-table-wrap"
				>
					<table className="telemetry-table telemetry-table--stack-wide">
						<caption className="sr-only">Persisted telemetry logs</caption>
						<thead>
							<tr>
								<th scope="col">Timestamp</th>
								<th scope="col">Level</th>
								<th scope="col">Service</th>
								<th scope="col">Message</th>
								<th scope="col">Inspect</th>
							</tr>
						</thead>
						<tbody>
							{rows.length === 0 ? (
								<tr>
									<td
										colSpan={5}
										className="py-8 text-center text-sm text-muted-foreground"
									>
										No persisted logs matched your query.
									</td>
								</tr>
							) : (
								rows.map((log) => (
									<tr key={log.id}>
										<th
											scope="row"
											data-label="Timestamp"
											className="font-mono text-xs font-normal whitespace-nowrap text-muted-foreground kz-tabular"
										>
											{formatTimestamp(log.created_at)}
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
											className="max-w-full break-words md:max-w-lg md:truncate"
										>
											{log.message}
										</td>
										<td data-label="Inspect">
											<Button
												type="button"
												variant="outline"
												size="sm"
												onClick={() => setInspectedLog(log)}
												aria-label={`Inspect log ${log.id}`}
											>
												<Eye aria-hidden="true" />
												Details
											</Button>
										</td>
									</tr>
								))
							)}
						</tbody>
					</table>
				</section>
			</Card>
		</div>
	);
}
