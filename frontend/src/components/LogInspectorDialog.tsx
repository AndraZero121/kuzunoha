import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { formatMetadataPretty, formatTimestamp } from "../lib/format";
import { useTelemetry } from "../lib/telemetry-context";
import { notify } from "../lib/toast";
import { LogLevelBadge } from "./Badges";
import { NativeDialog } from "./NativeDialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

export function LogInspectorDialog() {
	const { inspectedLog, setInspectedLog } = useTelemetry();
	const [copied, setCopied] = useState(false);

	const prettyMeta = inspectedLog
		? formatMetadataPretty(inspectedLog.metadata)
		: null;

	const handleCopy = async () => {
		if (!inspectedLog) {
			return;
		}
		try {
			await navigator.clipboard.writeText(
				JSON.stringify(
					{
						service: inspectedLog.service,
						level: inspectedLog.level,
						message: inspectedLog.message,
						metadata: prettyMeta ? JSON.parse(prettyMeta) : null,
						created_at: inspectedLog.created_at,
					},
					null,
					2,
				),
			);
			setCopied(true);
			notify.success("Log payload copied to clipboard", "Copied");
			window.setTimeout(() => setCopied(false), 1800);
		} catch {
			notify.error("Clipboard access denied by browser", "Copy Failed");
		}
	};

	return (
		<NativeDialog
			open={inspectedLog !== null}
			onClose={() => setInspectedLog(null)}
			title="Log Entry Details"
			subtitle={
				inspectedLog
					? `${inspectedLog.service} · ${formatTimestamp(inspectedLog.created_at)}`
					: undefined
			}
			wide
		>
			{inspectedLog ? (
				<div className="space-y-4">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<LogLevelBadge level={inspectedLog.level} />
							<Badge variant="outline" className="font-mono">
								{inspectedLog.service}
							</Badge>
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
									Copied
								</>
							) : (
								<>
									<Copy aria-hidden="true" />
									Copy JSON
								</>
							)}
						</Button>
					</div>

					<div>
						<h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							Message
						</h2>
						<p className="mt-1.5 rounded-lg border border-border bg-muted/50 p-3 text-sm break-words">
							{inspectedLog.message}
						</p>
					</div>

					<div>
						<h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							Metadata
						</h2>
						{prettyMeta ? (
							<pre className="mt-1.5 overflow-x-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-xs leading-relaxed">
								{prettyMeta}
							</pre>
						) : (
							<p className="mt-1.5 text-xs text-muted-foreground">
								No structured metadata attached to this log entry.
							</p>
						)}
					</div>
				</div>
			) : null}
		</NativeDialog>
	);
}
