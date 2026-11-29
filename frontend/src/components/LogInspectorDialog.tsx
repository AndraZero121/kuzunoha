import { Check, Copy, Globe, Hash, Server, Ticket } from "lucide-react";
import { useState } from "react";
import { formatMetadataPretty, formatTimestamp } from "../lib/format";
import { useTelemetry } from "../lib/telemetry-context";
import { LogLevelBadge } from "./Badges";
import { InlineAlert } from "./InlineAlert";
import { NativeDialog } from "./NativeDialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

export function LogInspectorDialog() {
	const { inspectedLog, setInspectedLog } = useTelemetry();
	const [copied, setCopied] = useState(false);
	const [copyError, setCopyError] = useState<string | null>(null);

	const prettyMeta = inspectedLog
		? formatMetadataPretty(inspectedLog.metadata)
		: null;

	const handleCopy = async () => {
		if (!inspectedLog) {
			return;
		}
		setCopyError(null);
		try {
			await navigator.clipboard.writeText(
				JSON.stringify(
					{
						service: inspectedLog.service,
						level: inspectedLog.level,
						ticket_id: inspectedLog.ticket_id,
						trace_id: inspectedLog.trace_id,
						environment: inspectedLog.environment,
						host: inspectedLog.host,
						message: inspectedLog.message,
						metadata: prettyMeta ? JSON.parse(prettyMeta) : null,
						created_at: inspectedLog.created_at,
					},
					null,
					2,
				),
			);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1800);
		} catch {
			setCopyError("Izin clipboard ditolak browser.");
		}
	};

	return (
		<NativeDialog
			open={inspectedLog !== null}
			onClose={() => setInspectedLog(null)}
			title="Detail Log Telemetri"
			subtitle={
				inspectedLog
					? `${inspectedLog.service} · ${formatTimestamp(inspectedLog.created_at)}`
					: undefined
			}
			wide
		>
			{inspectedLog ? (
				<div className="space-y-4">
					{copyError ? (
						<InlineAlert variant="error" message={copyError} />
					) : null}

					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex flex-wrap items-center gap-2">
							<LogLevelBadge level={inspectedLog.level} />
							<Badge variant="outline" className="font-mono">
								{inspectedLog.service}
							</Badge>
							{inspectedLog.ticket_id ? (
								<Badge variant="warning" className="font-mono">
									<Ticket aria-hidden="true" />
									{inspectedLog.ticket_id}
								</Badge>
							) : null}
							{inspectedLog.trace_id ? (
								<Badge variant="secondary" className="font-mono">
									<Hash aria-hidden="true" />
									{inspectedLog.trace_id}
								</Badge>
							) : null}
							{inspectedLog.environment ? (
								<Badge variant="outline" className="font-mono">
									<Globe aria-hidden="true" />
									{inspectedLog.environment}
								</Badge>
							) : null}
							{inspectedLog.host ? (
								<Badge variant="outline" className="font-mono">
									<Server aria-hidden="true" />
									{inspectedLog.host}
								</Badge>
							) : null}
						</div>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => void handleCopy()}
						>
							{copied ? (
								<>
									<Check aria-hidden="true" />
									Tersalin
								</>
							) : (
								<>
									<Copy aria-hidden="true" />
									Salin JSON
								</>
							)}
						</Button>
					</div>

					<div>
						<h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							Pesan Log
						</h2>
						<p className="mt-1.5 rounded-lg border border-border bg-muted/50 p-3 text-sm break-words leading-relaxed">
							{inspectedLog.message}
						</p>
					</div>

					<div>
						<h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							Metadata Terstruktur
						</h2>
						{prettyMeta ? (
							<pre className="mt-1.5 overflow-x-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-xs leading-relaxed">
								{prettyMeta}
							</pre>
						) : (
							<p className="mt-1.5 text-xs text-muted-foreground">
								Tidak ada payload metadata JSON pada entri log ini.
							</p>
						)}
					</div>
				</div>
			) : null}
		</NativeDialog>
	);
}
