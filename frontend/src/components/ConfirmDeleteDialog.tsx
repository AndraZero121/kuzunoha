import { Trash2 } from "lucide-react";
import type { MonitorSummary } from "../lib/types";
import { NativeDialog } from "./NativeDialog";
import { Button } from "./ui/button";

interface ConfirmDeleteDialogProps {
	target: MonitorSummary | null;
	deleting: boolean;
	onCancel: () => void;
	onConfirm: () => void;
}

export function ConfirmDeleteDialog({
	target,
	deleting,
	onCancel,
	onConfirm,
}: ConfirmDeleteDialogProps) {
	return (
		<NativeDialog
			open={target !== null}
			onClose={onCancel}
			title="Hapus Target Monitor?"
			subtitle="Menghapus target monitor akan sekaligus menghapus seluruh riwayat probe uptime-nya dari SQLite."
		>
			{target ? (
				<div className="space-y-4">
					<div className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
						<div className="font-semibold text-foreground">{target.name}</div>
						<div className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
							{target.url}
						</div>
					</div>

					<div className="flex justify-end gap-2">
						<Button
							type="button"
							variant="outline"
							autoFocus
							onClick={onCancel}
						>
							Batal
						</Button>
						<Button
							type="button"
							variant="destructive"
							disabled={deleting}
							onClick={onConfirm}
						>
							<Trash2 aria-hidden="true" />
							{deleting ? "Menghapus..." : "Hapus Monitor"}
						</Button>
					</div>
				</div>
			) : null}
		</NativeDialog>
	);
}
