use crate::tail::TailOptions;
use std::{
    env,
    fmt::Write as _,
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    process::ExitCode,
};

const API_KEY_PREFIX: &str = "kzn_";
const DEFAULT_ENV_FILE: &str = ".env";
const DEFAULT_ENV_TEMPLATE: &str = "\
# ==============================================================================
# Kuzunoha — Environment Configuration
# Do not commit this file to version control.
# ==============================================================================

BIND_ADDR=0.0.0.0:8080
DATABASE_URL=sqlite:telemetry.db?mode=rwc
";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeygenOptions {
    pub write_env: bool,
    pub env_file: PathBuf,
    pub quiet: bool,
}

impl Default for KeygenOptions {
    fn default() -> Self {
        Self {
            write_env: false,
            env_file: PathBuf::from(DEFAULT_ENV_FILE),
            quiet: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CliCommand {
    Serve,
    Keygen(KeygenOptions),
    Tail(TailOptions),
    Help,
    Version,
}

/// Parse command-line arguments (excluding the binary name).
pub fn parse_args() -> Result<CliCommand, String> {
    parse_args_from(env::args().skip(1))
}

fn parse_args_from<I, S>(args: I) -> Result<CliCommand, String>
where
    I: IntoIterator<Item = S>,
    S: Into<String>,
{
    let mut iter = args.into_iter().map(Into::into);
    let Some(first) = iter.next() else {
        return Ok(CliCommand::Serve);
    };

    match first.as_str() {
        "-h" | "--help" | "help" => Ok(CliCommand::Help),
        "-V" | "--version" | "version" => Ok(CliCommand::Version),
        "keygen" | "init-env" => parse_keygen_options(iter, first == "init-env"),
        "tail" | "ship" => parse_tail_options(iter),
        other => Err(format!(
            "Perintah atau flag tidak dikenal: '{other}'. Gunakan `kuzunoha --help`."
        )),
    }
}

fn next_flag_value<I>(iter: &mut I, flag: &str) -> Result<String, String>
where
    I: Iterator<Item = String>,
{
    iter.next()
        .filter(|v| !v.trim().is_empty())
        .ok_or_else(|| format!("Flag `{flag}` membutuhkan nilai argumen."))
}

fn parse_tail_options<I>(mut iter: I) -> Result<CliCommand, String>
where
    I: Iterator<Item = String>,
{
    let mut opts = TailOptions::default();

    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "-h" | "--help" => return Ok(CliCommand::Help),
            "--from-beginning" | "--start" => opts.from_beginning = true,
            "--service" => opts.service = next_flag_value(&mut iter, "--service")?,
            "--env" | "--environment" => {
                opts.environment = Some(next_flag_value(&mut iter, "--env")?);
            }
            "--host" => opts.host = Some(next_flag_value(&mut iter, "--host")?),
            "--url" => opts.url = next_flag_value(&mut iter, "--url")?,
            "--api-key" => opts.api_key = Some(next_flag_value(&mut iter, "--api-key")?),
            "--level" => {
                let lvl = next_flag_value(&mut iter, "--level")?.to_uppercase();
                if lvl != "AUTO" {
                    opts.level_override = Some(lvl);
                }
            }
            "-" => opts.file = None,
            val if val.starts_with("--service=") => {
                opts.service = val.trim_start_matches("--service=").to_string();
            }
            val if val.starts_with("--env=") => {
                opts.environment = Some(val.trim_start_matches("--env=").to_string());
            }
            val if val.starts_with("--host=") => {
                opts.host = Some(val.trim_start_matches("--host=").to_string());
            }
            val if val.starts_with("--url=") => {
                opts.url = val.trim_start_matches("--url=").to_string();
            }
            val if val.starts_with("--api-key=") => {
                opts.api_key = Some(val.trim_start_matches("--api-key=").to_string());
            }
            val if val.starts_with("--level=") => {
                let lvl = val.trim_start_matches("--level=").to_uppercase();
                if lvl != "AUTO" && !lvl.is_empty() {
                    opts.level_override = Some(lvl);
                }
            }
            other if other.starts_with('-') => {
                return Err(format!(
                    "Opsi tidak dikenal untuk `tail`: '{other}'. Gunakan `kuzunoha --help`."
                ));
            }
            file_arg => {
                opts.file = Some(PathBuf::from(file_arg));
            }
        }
    }

    Ok(CliCommand::Tail(opts))
}

fn parse_keygen_options<I>(mut iter: I, write_env_default: bool) -> Result<CliCommand, String>
where
    I: Iterator<Item = String>,
{
    let mut opts = KeygenOptions {
        write_env: write_env_default,
        ..KeygenOptions::default()
    };

    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "-h" | "--help" => return Ok(CliCommand::Help),
            "-w" | "--write-env" => opts.write_env = true,
            "-q" | "--quiet" => opts.quiet = true,
            "--env-file" => {
                let path = iter
                    .next()
                    .filter(|p| !p.trim().is_empty())
                    .ok_or_else(|| "Flag `--env-file` membutuhkan argumen path.".to_string())?;
                opts.env_file = PathBuf::from(path);
                opts.write_env = true;
            }
            value if value.starts_with("--env-file=") => {
                let path = value.trim_start_matches("--env-file=");
                if path.trim().is_empty() {
                    return Err("Flag `--env-file=` membutuhkan path yang valid.".into());
                }
                opts.env_file = PathBuf::from(path);
                opts.write_env = true;
            }
            other => {
                return Err(format!(
                    "Opsi tidak dikenal untuk `keygen`: '{other}'. Gunakan `kuzunoha --help`."
                ));
            }
        }
    }

    Ok(CliCommand::Keygen(opts))
}

/// Generate a 256-bit cryptographically random `INGEST_API_KEY` (`kzn_` + 64 hex chars).
pub fn generate_ingest_api_key() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    rustls::crypto::ring::default_provider()
        .secure_random
        .fill(&mut bytes)
        .map_err(|_| "Gagal membaca entropi kriptografis dari OS".to_string())?;

    let mut key = String::with_capacity(API_KEY_PREFIX.len() + bytes.len() * 2);
    key.push_str(API_KEY_PREFIX);
    for byte in bytes {
        let _ = write!(&mut key, "{byte:02x}");
    }
    Ok(key)
}

fn format_updated_env_content(existing: &str, key: &str) -> String {
    let line_ending = if existing.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };

    let mut replaced = false;
    let mut lines: Vec<String> = existing
        .lines()
        .map(|line| {
            let trimmed = line.trim_start();
            if trimmed.starts_with("INGEST_API_KEY=") {
                replaced = true;
                format!("INGEST_API_KEY={key}")
            } else if trimmed.starts_with("export INGEST_API_KEY=") {
                replaced = true;
                format!("export INGEST_API_KEY={key}")
            } else {
                line.to_string()
            }
        })
        .collect();

    if !replaced {
        lines.push(format!("INGEST_API_KEY={key}"));
    }

    let mut output = lines.join(line_ending);
    output.push_str(line_ending);
    output
}

fn load_seed_env_content(target_path: &Path) -> String {
    let example_path = target_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(|dir| dir.join(".env.example"))
        .unwrap_or_else(|| PathBuf::from(".env.example"));

    if target_path.file_name().is_some_and(|name| name == ".env")
        && let Ok(example) = fs::read_to_string(example_path)
    {
        return example;
    }

    DEFAULT_ENV_TEMPLATE.to_string()
}

/// Write or rotate `INGEST_API_KEY` inside the specified `.env` file.
pub fn upsert_env_api_key(path: &Path, key: &str) -> io::Result<bool> {
    let existed = path.exists();
    let base_content = if existed {
        fs::read_to_string(path)?
    } else {
        load_seed_env_content(path)
    };

    let updated = format_updated_env_content(&base_content, key);

    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent)?;
    }

    fs::write(path, updated.as_bytes())?;
    restrict_secret_permissions(path)?;

    Ok(existed)
}

#[cfg(unix)]
fn restrict_secret_permissions(path: &Path) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o600))
}

#[cfg(not(unix))]
fn restrict_secret_permissions(_path: &Path) -> io::Result<()> {
    Ok(())
}

pub fn print_help() {
    println!(
        "\
kuzunoha {version} — Self-Hosted Real-Time Uptime & Log Telemetry Dashboard

USAGE:
  kuzunoha                       Start the HTTP & SSE telemetry server
  kuzunoha keygen [OPTIONS]      Generate a cryptographically random INGEST_API_KEY
  kuzunoha init-env [OPTIONS]    Shortcut for `kuzunoha keygen --write-env`
  kuzunoha tail [FILE] [OPTS]    Stream a log file or stdin into POST /api/v1/ingest
  kuzunoha --help                Show this help information
  kuzunoha --version             Print binary version

KEYGEN OPTIONS:
  -w, --write-env                Write/update INGEST_API_KEY in `.env` (mode 0600)
      --env-file <PATH>          Write/update INGEST_API_KEY in a custom env file
  -q, --quiet                    Print only the generated API key value

TAIL / SHIP OPTIONS:
      --service <NAME>           Logical service name (default: cli-tail)
      --env <ENV>                Optional deployment environment (e.g. prod)
      --host <HOST>              Optional source host tag
      --url <BASE_URL>           Target Kuzunoha server URL (default: http://127.0.0.1:8080)
      --api-key <KEY>            API key (defaults to INGEST_API_KEY from env/.env)
      --level <LEVEL>            Force log level or `auto` to infer (default: auto)
      --from-beginning           Read file from start instead of seeking to EOF",
        version = env!("CARGO_PKG_VERSION")
    );
}

/// Execute synchronous CLI subcommands (never called for `CliCommand::Serve` or `Tail`).
pub fn execute_non_serve(cmd: CliCommand) -> ExitCode {
    match cmd {
        CliCommand::Serve | CliCommand::Tail(_) => ExitCode::SUCCESS,
        CliCommand::Help => {
            print_help();
            ExitCode::SUCCESS
        }
        CliCommand::Version => {
            println!("kuzunoha {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        CliCommand::Keygen(opts) => run_keygen(opts),
    }
}

fn run_keygen(opts: KeygenOptions) -> ExitCode {
    let key = match generate_ingest_api_key() {
        Ok(k) => k,
        Err(err) => {
            let _ = writeln!(io::stderr(), "Error: {err}");
            return ExitCode::FAILURE;
        }
    };

    if !opts.write_env {
        println!("{key}");
        return ExitCode::SUCCESS;
    }

    match upsert_env_api_key(&opts.env_file, &key) {
        Ok(existed) => {
            if opts.quiet {
                println!("{key}");
            } else {
                let verb = if existed { "Updated" } else { "Created" };
                println!(
                    "{verb} {} with new INGEST_API_KEY:\n{key}",
                    opts.env_file.display()
                );
            }
            ExitCode::SUCCESS
        }
        Err(err) => {
            let _ = writeln!(
                io::stderr(),
                "Error writing {}: {err}",
                opts.env_file.display()
            );
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn parses_serve_and_help_and_version_commands() {
        assert_eq!(parse_args_from(Vec::<String>::new()), Ok(CliCommand::Serve));
        assert_eq!(parse_args_from(["--help"]), Ok(CliCommand::Help));
        assert_eq!(parse_args_from(["-h"]), Ok(CliCommand::Help));
        assert_eq!(parse_args_from(["--version"]), Ok(CliCommand::Version));
        assert_eq!(parse_args_from(["-V"]), Ok(CliCommand::Version));
    }

    #[test]
    fn parses_keygen_and_init_env_flags() {
        assert_eq!(
            parse_args_from(["keygen"]),
            Ok(CliCommand::Keygen(KeygenOptions {
                write_env: false,
                env_file: PathBuf::from(".env"),
                quiet: false,
            }))
        );

        assert_eq!(
            parse_args_from(["keygen", "--write-env", "--quiet"]),
            Ok(CliCommand::Keygen(KeygenOptions {
                write_env: true,
                env_file: PathBuf::from(".env"),
                quiet: true,
            }))
        );

        assert_eq!(
            parse_args_from(["init-env", "--env-file", "/tmp/kzn.env"]),
            Ok(CliCommand::Keygen(KeygenOptions {
                write_env: true,
                env_file: PathBuf::from("/tmp/kzn.env"),
                quiet: false,
            }))
        );

        assert_eq!(
            parse_args_from(["keygen", "--env-file=/tmp/custom.env"]),
            Ok(CliCommand::Keygen(KeygenOptions {
                write_env: true,
                env_file: PathBuf::from("/tmp/custom.env"),
                quiet: false,
            }))
        );

        assert!(parse_args_from(["unknown-cmd"]).is_err());
        assert!(parse_args_from(["keygen", "--env-file"]).is_err());
    }

    #[test]
    fn parses_tail_options_and_file_or_stdin() {
        assert_eq!(
            parse_args_from([
                "tail",
                "/var/log/app.log",
                "--service",
                "auth-api",
                "--env",
                "prod",
                "--from-beginning",
            ]),
            Ok(CliCommand::Tail(TailOptions {
                file: Some(PathBuf::from("/var/log/app.log")),
                service: "auth-api".into(),
                environment: Some("prod".into()),
                host: None,
                url: "http://127.0.0.1:8080".into(),
                api_key: None,
                level_override: None,
                from_beginning: true,
            }))
        );

        assert_eq!(
            parse_args_from(["ship", "-", "--service=worker", "--level=error"]),
            Ok(CliCommand::Tail(TailOptions {
                file: None,
                service: "worker".into(),
                environment: None,
                host: None,
                url: "http://127.0.0.1:8080".into(),
                api_key: None,
                level_override: Some("ERROR".into()),
                from_beginning: false,
            }))
        );
    }

    #[test]
    fn generated_api_keys_are_unique_and_well_formed() {
        let first = generate_ingest_api_key().expect("keygen should succeed");
        let second = generate_ingest_api_key().expect("keygen should succeed");

        assert!(first.starts_with(API_KEY_PREFIX));
        assert_eq!(first.len(), API_KEY_PREFIX.len() + 64);
        assert!(
            first[API_KEY_PREFIX.len()..]
                .chars()
                .all(|c| c.is_ascii_hexdigit())
        );
        assert_ne!(first, second);
    }

    #[test]
    fn upsert_env_creates_and_rotates_key_preserving_other_vars() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock after epoch")
            .as_nanos();
        let temp_dir = env::temp_dir().join(format!("kuzunoha-cli-test-{unique}"));
        let env_path = temp_dir.join(".env");

        let existed_initially = upsert_env_api_key(&env_path, "kzn_firstkey").unwrap();
        assert!(!existed_initially);
        let initial = fs::read_to_string(&env_path).unwrap();
        assert!(initial.contains("BIND_ADDR=0.0.0.0:8080"));
        assert!(initial.contains("DATABASE_URL=sqlite:telemetry.db?mode=rwc"));
        assert!(initial.contains("INGEST_API_KEY=kzn_firstkey"));

        let existed_second = upsert_env_api_key(&env_path, "kzn_rotatedkey").unwrap();
        assert!(existed_second);
        let rotated = fs::read_to_string(&env_path).unwrap();
        assert!(rotated.contains("BIND_ADDR=0.0.0.0:8080"));
        assert!(rotated.contains("INGEST_API_KEY=kzn_rotatedkey"));
        assert!(!rotated.contains("kzn_firstkey"));

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
