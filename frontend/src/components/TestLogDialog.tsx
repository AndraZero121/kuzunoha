import { Send } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { sendIngestLog } from "../lib/api";
import { useTelemetry } from "../lib/telemetry-context";
import { notify } from "../lib/toast";
import { NativeDialog } from "./NativeDialog";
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

export function TestLogDialog() {
	const { apiKey, testLogDialogOpen, setTestLogDialogOpen, handleApiError } =
		useTelemetry();

	const [service, setService] = useState("checkout-api");
	const [level, setLevel] = useState("INFO");
	const [message, setMessage] = useState("Processed payment webhook smoothly");
	const [metadataRaw, setMetadataRaw] = useState(
		'{\n  "region": "ap-southeast-1",\n  "duration_ms": 84\n}',
	);
	const [submitting, setSubmitting] = useState(false);

	const serviceId = useId();
	const levelId = useId();
	const messageId = useId();
	const metadataId = useId();
	const metadataHintId = useId();

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();

		if (!service.trim() || !message.trim()) {
			notify.warning("Service and message cannot be empty", "Validation");
			return;
		}

		let parsedMetadata: unknown;
		if (metadataRaw.trim()) {
			try {
				parsedMetadata = JSON.parse(metadataRaw);
			} catch {
				notify.error("Metadata must be valid JSON", "Invalid JSON");
				return;
			}
		}

		setSubmitting(true);
		try {
			await sendIngestLog(apiKey, {
				service: service.trim(),
				level,
				message: message.trim(),
				metadata: parsedMetadata,
			});
			notify.success(
				`Sent ${level} log for ${service.trim()}`,
				"Log Ingested (202)",
			);
			setTestLogDialogOpen(false);
		} catch (err) {
			handleApiError(err, "Log Ingest Failed");
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<NativeDialog
			open={testLogDialogOpen}
			onClose={() => setTestLogDialogOpen(false)}
			title="Send Test Telemetry Log"
			subtitle="Dispatches a live POST /api/v1/ingest event and streams it via SSE."
		>
			<form onSubmit={handleSubmit} className="space-y-4">
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div className="space-y-1.5">
						<Label htmlFor={serviceId}>Service Name</Label>
						<Input
							id={serviceId}
							type="text"
							required
							value={service}
							onChange={(e) => setService(e.target.value)}
							placeholder="auth-api"
						/>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor={levelId}>Level</Label>
						<Select value={level} onValueChange={setLevel}>
							<SelectTrigger id={levelId}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="TRACE">TRACE</SelectItem>
								<SelectItem value="DEBUG">DEBUG</SelectItem>
								<SelectItem value="INFO">INFO</SelectItem>
								<SelectItem value="WARN">WARN</SelectItem>
								<SelectItem value="ERROR">ERROR</SelectItem>
								<SelectItem value="FATAL">FATAL</SelectItem>
							</SelectContent>
						</Select>
					</div>
				</div>

				<div className="space-y-1.5">
					<Label htmlFor={messageId}>Message</Label>
					<Input
						id={messageId}
						type="text"
						required
						value={message}
						onChange={(e) => setMessage(e.target.value)}
						placeholder="Describe the telemetry event"
					/>
				</div>

				<div className="space-y-1.5">
					<Label htmlFor={metadataId}>Metadata JSON (optional)</Label>
					<p id={metadataHintId} className="text-xs text-muted-foreground">
						Any valid JSON object, array, or primitive. Leave blank to omit.
					</p>
					<Textarea
						id={metadataId}
						aria-describedby={metadataHintId}
						value={metadataRaw}
						onChange={(e) => setMetadataRaw(e.target.value)}
						className="font-mono text-xs"
					/>
				</div>

				<div className="flex justify-end gap-2 pt-2">
					<Button
						type="button"
						variant="outline"
						onClick={() => setTestLogDialogOpen(false)}
					>
						Cancel
					</Button>
					<Button type="submit" disabled={submitting}>
						<Send aria-hidden="true" />
						{submitting ? "Sending..." : "Send Log"}
					</Button>
				</div>
			</form>
		</NativeDialog>
	);
}
