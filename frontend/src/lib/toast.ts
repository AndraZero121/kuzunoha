import "./jquery-shim";
import toastr from "toastr";

toastr.options = {
	closeButton: true,
	debug: false,
	newestOnTop: true,
	progressBar: true,
	positionClass: "toast-bottom-right",
	preventDuplicates: false,
	showDuration: 220,
	hideDuration: 320,
	timeOut: 4500,
	extendedTimeOut: 1500,
	showEasing: "swing",
	hideEasing: "swing",
	showMethod: "fadeIn",
	hideMethod: "fadeOut",
	escapeHtml: true,
};

export const notify = {
	success(message: string, title = "Success") {
		toastr.success(message, title);
	},
	info(message: string, title = "Telemetry") {
		toastr.info(message, title);
	},
	warning(message: string, title = "Warning") {
		toastr.warning(message, title);
	},
	error(message: string, title = "Alert") {
		toastr.error(message, title);
	},
};
