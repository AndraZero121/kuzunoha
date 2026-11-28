import { X } from "lucide-react";
import {
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { Button } from "./ui/button";

const DialogPortalContext = createContext<HTMLElement | null>(null);

export function useDialogPortalContainer(): HTMLElement | null {
	return useContext(DialogPortalContext);
}

interface NativeDialogProps {
	open: boolean;
	onClose: () => void;
	title: string;
	subtitle?: string;
	wide?: boolean;
	dismissible?: boolean;
	children: ReactNode;
}

export function NativeDialog({
	open,
	onClose,
	title,
	subtitle,
	wide = false,
	dismissible = true,
	children,
}: NativeDialogProps) {
	const dialogRef = useRef<HTMLDialogElement>(null);
	const [portalEl, setPortalEl] = useState<HTMLDialogElement | null>(null);
	const titleId = useId();
	const pressedOutsideRef = useRef(false);

	useEffect(() => {
		setPortalEl(dialogRef.current);
	}, []);

	useEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog) {
			return;
		}
		if (open && !dialog.open) {
			dialog.showModal();
		} else if (!open && dialog.open) {
			dialog.close();
		}
	}, [open]);

	useEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog || !dismissible || "closedBy" in HTMLDialogElement.prototype) {
			return;
		}
		const isOutside = (event: PointerEvent) => {
			const rect = dialog.getBoundingClientRect();
			return (
				event.clientX < rect.left ||
				event.clientX > rect.right ||
				event.clientY < rect.top ||
				event.clientY > rect.bottom
			);
		};
		const onPointerDown = (event: PointerEvent) => {
			pressedOutsideRef.current = isOutside(event);
		};
		const onPointerUp = (event: PointerEvent) => {
			if (pressedOutsideRef.current && isOutside(event)) {
				dialog.close();
			}
			pressedOutsideRef.current = false;
		};
		dialog.addEventListener("pointerdown", onPointerDown);
		dialog.addEventListener("pointerup", onPointerUp);
		return () => {
			dialog.removeEventListener("pointerdown", onPointerDown);
			dialog.removeEventListener("pointerup", onPointerUp);
		};
	}, [dismissible]);

	const handleNativeClose = () => {
		if (dialogRef.current) {
			dialogRef.current.returnValue = "";
		}
		onClose();
	};

	const closedByProps: Record<string, string> = {
		closedby: dismissible ? "any" : "closerequest",
	};

	return (
		<dialog
			ref={dialogRef}
			aria-labelledby={titleId}
			onClose={handleNativeClose}
			className={`kz-dialog ${wide ? "kz-dialog--wide" : ""}`}
			{...closedByProps}
		>
			<DialogPortalContext.Provider value={portalEl}>
				<div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
					<div>
						<h1
							id={titleId}
							className="text-base font-semibold text-foreground"
						>
							{title}
						</h1>
						{subtitle ? (
							<p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
						) : null}
					</div>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						onClick={() => dialogRef.current?.close()}
						aria-label="Close dialog"
					>
						<X aria-hidden="true" />
					</Button>
				</div>
				<div className="overflow-y-auto px-5 py-4">{children}</div>
			</DialogPortalContext.Provider>
		</dialog>
	);
}
