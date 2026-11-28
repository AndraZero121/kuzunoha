import { KeyRound, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { useTelemetry } from "../lib/telemetry-context";
import { notify } from "../lib/toast";
import { NativeDialog } from "./NativeDialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export function ApiKeyDialog() {
	const { apiKey, setApiKey, apiKeyDialogOpen, setApiKeyDialogOpen } =
		useTelemetry();
	const [draft, setDraft] = useState(apiKey);
	const inputId = useId();
	const hintId = useId();

	useEffect(() => {
		if (apiKeyDialogOpen) {
			setDraft(apiKey);
		}
	}, [apiKey, apiKeyDialogOpen]);

	const handleSubmit = (e: FormEvent) => {
		e.preventDefault();
		setApiKey(draft);
		setApiKeyDialogOpen(false);
		if (draft.trim()) {
			notify.success("API key saved to browser storage", "API Key Updated");
		} else {
			notify.info("API key cleared from browser storage", "API Key Cleared");
		}
	};

	const handleClear = () => {
		setDraft("");
		setApiKey("");
		setApiKeyDialogOpen(false);
		notify.info("API key cleared from browser storage", "API Key Cleared");
	};

	return (
		<NativeDialog
			open={apiKeyDialogOpen}
			onClose={() => setApiKeyDialogOpen(false)}
			title="Configure Ingest & Management API Key"
			subtitle="Required for creating or updating monitors and sending test logs via x-api-key."
		>
			<form onSubmit={handleSubmit} className="space-y-4">
				<div className="space-y-1.5">
					<Label htmlFor={inputId}>INGEST_API_KEY (x-api-key)</Label>
					<p id={hintId} className="text-xs text-muted-foreground">
						Stored locally in your browser&apos;s localStorage and sent only in
						the <code className="font-mono">x-api-key</code> header.
					</p>
					<Input
						id={inputId}
						type="password"
						value={draft}
						onChange={(e) => setDraft(e.target.value)}
						aria-describedby={hintId}
						placeholder="Enter your INGEST_API_KEY"
						autoComplete="off"
						className="font-mono"
					/>
				</div>

				<div className="flex flex-wrap items-center justify-between gap-2 pt-2">
					<Button
						type="button"
						variant="destructive"
						size="sm"
						onClick={handleClear}
					>
						<Trash2 aria-hidden="true" />
						Clear Key
					</Button>
					<div className="flex items-center gap-2">
						<Button
							type="button"
							variant="outline"
							onClick={() => setApiKeyDialogOpen(false)}
						>
							Cancel
						</Button>
						<Button type="submit">
							<KeyRound aria-hidden="true" />
							Save Key
						</Button>
					</div>
				</div>
			</form>
		</NativeDialog>
	);
}
