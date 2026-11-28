use axum::{
    http::{StatusCode, Uri, header},
    response::{IntoResponse, Response},
};
use rust_embed::Embed;

#[derive(Embed)]
#[folder = "frontend/dist"]
#[allow_missing = true]
struct FrontendAssets;

pub async fn static_handler(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let target = if path.is_empty() { "index.html" } else { path };

    if let Some(content) = FrontendAssets::get(target) {
        let mime = mime_guess::from_path(target).first_or_octet_stream();
        let content_type = if target == "index.html" {
            "text/html; charset=utf-8"
        } else {
            mime.as_ref()
        };
        return ([(header::CONTENT_TYPE, content_type)], content.data).into_response();
    }

    // Jangan kembalikan SPA fallback untuk endpoint API atau asset statis yang tidak ada
    if path == "api" || path.starts_with("api/") || path.starts_with("assets/") {
        return (StatusCode::NOT_FOUND, "Not Found").into_response();
    }

    match FrontendAssets::get("index.html") {
        Some(index) => (
            [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
            index.data,
        )
            .into_response(),
        None => (StatusCode::NOT_FOUND, "Frontend dist belum di-build").into_response(),
    }
}
