//! vigil-agent: a small host agent for Vigil.
//!
//! * samples CPU, memory, swap, disk, load and network every `sample_s`
//! * sends all samples in ONE request every `report_s` (default 300 s), so each
//!   machine costs the Worker ~288 requests and a few hundred D1 rows per day
//! * runs internal checks (http / keyword / tcp / icmp) assigned to it and
//!   reports immediately when one of them changes state
//!
//! Configuration: VIGIL_SERVER, VIGIL_TOKEN (env, or a KEY=VALUE file at
//! VIGIL_CONFIG, /etc/vigil-agent.env, or vigil-agent.env next to the binary).

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::net::{TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use sysinfo::{Disks, Networks, System};

const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, Deserialize)]
struct Monitor {
    id: i64,
    #[serde(default)]
    name: String,
    #[serde(rename = "type")]
    kind: String,
    target: String,
    #[serde(default = "d60")]
    interval_s: u64,
    #[serde(default = "d10k")]
    timeout_ms: u64,
    #[serde(default)]
    config: Value,
}
fn d60() -> u64 { 60 }
fn d10k() -> u64 { 10_000 }

#[derive(Debug, Deserialize)]
struct Config {
    #[serde(default = "d300")]
    report_s: u64,
    #[serde(default = "d30")]
    sample_s: u64,
    #[serde(default)]
    monitors: Vec<Monitor>,
}
fn d300() -> u64 { 300 }
fn d30() -> u64 { 30 }

#[derive(Debug, Serialize, Clone)]
struct CheckResult {
    id: i64,
    status: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    latency: Option<u64>,
    #[serde(skip_serializing_if = "String::is_empty")]
    msg: String,
}

fn now() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

fn load_env_file() {
    let mut paths: Vec<std::path::PathBuf> = vec![];
    if let Ok(p) = std::env::var("VIGIL_CONFIG") { paths.push(p.into()); }
    paths.push("/etc/vigil-agent.env".into());
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() { paths.push(dir.join("vigil-agent.env")); }
    }
    for p in paths {
        if let Ok(s) = std::fs::read_to_string(&p) {
            for line in s.lines() {
                let line = line.trim();
                if line.starts_with('#') { continue; }
                if let Some((k, v)) = line.split_once('=') {
                    if std::env::var(k.trim()).is_err() { std::env::set_var(k.trim(), v.trim().trim_matches('"')); }
                }
            }
            break;
        }
    }
}

struct Agent {
    server: String,
    token: String,
    http: ureq::Agent,
    sys: System,
    disks: Disks,
    nets: Networks,
    last_net: Option<(Instant, u64, u64)>,
    samples: Vec<Value>,
    results: Vec<CheckResult>,
    last_status: HashMap<i64, u8>,
    last_run: HashMap<i64, Instant>,
    info_sent: Option<Instant>,
    cfg: Config,
}

impl Agent {
    fn new(server: String, token: String) -> Self {
        let http = ureq::AgentBuilder::new()
            .timeout(Duration::from_secs(30))
            .user_agent(&format!("vigil-agent/{VERSION}"))
            .build();
        let mut sys = System::new();
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        Agent {
            server: server.trim_end_matches('/').to_string(),
            token,
            http,
            sys,
            disks: Disks::new_with_refreshed_list(),
            nets: Networks::new_with_refreshed_list(),
            last_net: None,
            samples: vec![],
            results: vec![],
            last_status: HashMap::new(),
            last_run: HashMap::new(),
            info_sent: None,
            cfg: Config { report_s: 300, sample_s: 30, monitors: vec![] },
        }
    }

    fn fetch_config(&mut self) -> Result<(), String> {
        let res = self.http.get(&format!("{}/api/agent/config", self.server))
            .set("authorization", &format!("Bearer {}", self.token))
            .call().map_err(|e| e.to_string())?;
        self.cfg = res.into_json::<Config>().map_err(|e| e.to_string())?;
        Ok(())
    }

    fn info(&self) -> Value {
        let cpu = self.sys.cpus().first().map(|c| c.brand().trim().to_string()).unwrap_or_default();
        json!({
            "os": System::name().unwrap_or_default(),
            "os_version": System::os_version().unwrap_or_default(),
            "kernel": System::kernel_version().unwrap_or_default(),
            "arch": System::cpu_arch().unwrap_or_else(|| std::env::consts::ARCH.to_string()),
            "hostname": System::host_name().unwrap_or_default(),
            "cpu": cpu,
            "cores": self.sys.cpus().len(),
            "mem_total": self.sys.total_memory(),
            "disk_total": self.disk_totals().1,
            "virt": if std::path::Path::new("/.dockerenv").exists() { "docker" } else { "" },
            "agent": VERSION,
        })
    }

    /// (used, total) over real, de-duplicated local filesystems.
    fn disk_totals(&self) -> (u64, u64) {
        let root = std::env::var("VIGIL_HOST_ROOT").ok();
        let mut seen = std::collections::HashSet::new();
        let (mut used, mut total) = (0u64, 0u64);
        for d in self.disks.list() {
            let fs = d.file_system().to_string_lossy().to_lowercase();
            if ["tmpfs", "devtmpfs", "overlay", "squashfs", "proc", "sysfs", "nsfs", "autofs"].iter().any(|x| fs == *x) { continue; }
            let mp = d.mount_point().to_string_lossy().to_string();
            if let Some(r) = &root { if !mp.starts_with(r.as_str()) { continue; } }
            if !seen.insert(d.name().to_string_lossy().to_string()) { continue; }
            total += d.total_space();
            used += d.total_space().saturating_sub(d.available_space());
        }
        (used, total)
    }

    fn sample(&mut self) {
        self.sys.refresh_cpu_usage();
        self.sys.refresh_memory();
        self.disks.refresh_list();
        self.nets.refresh();
        let (rx_total, tx_total) = self.nets.iter()
            .filter(|(name, _)| !name.starts_with("lo") && !name.starts_with("docker") && !name.starts_with("veth") && !name.starts_with("br-"))
            .fold((0u64, 0u64), |(r, t), (_, n)| (r + n.total_received(), t + n.total_transmitted()));
        let t = Instant::now();
        let (rx, tx) = match self.last_net {
            Some((t0, r0, x0)) => {
                let dt = t.duration_since(t0).as_secs_f64().max(0.001);
                ((rx_total.saturating_sub(r0)) as f64 / dt, (tx_total.saturating_sub(x0)) as f64 / dt)
            }
            None => (0.0, 0.0),
        };
        self.last_net = Some((t, rx_total, tx_total));
        let mem_total = self.sys.total_memory().max(1);
        let mem_used = self.sys.used_memory();
        let swap = if self.sys.total_swap() > 0 { self.sys.used_swap() as f64 / self.sys.total_swap() as f64 * 100.0 } else { 0.0 };
        let (disk_used, disk_total) = self.disk_totals();
        let load = System::load_average();
        self.samples.push(json!({
            "t": now(),
            "cpu": (self.sys.global_cpu_usage() as f64 * 10.0).round() / 10.0,
            "mem": (mem_used as f64 / mem_total as f64 * 1000.0).round() / 10.0,
            "mem_used": mem_used, "mem_total": mem_total,
            "swap": (swap * 10.0).round() / 10.0,
            "disk": if disk_total > 0 { (disk_used as f64 / disk_total as f64 * 1000.0).round() / 10.0 } else { 0.0 },
            "disk_used": disk_used, "disk_total": disk_total,
            "load1": load.one, "load5": load.five, "load15": load.fifteen,
            "rx": rx.round(), "tx": tx.round(), "rx_total": rx_total, "tx_total": tx_total,
            "uptime": System::uptime(),
        }));
        if self.samples.len() > 240 { self.samples.drain(0..self.samples.len() - 240); }
    }

    /// Run due checks; returns true when any monitor changed state.
    fn run_checks(&mut self) -> bool {
        let mut changed = false;
        let due: Vec<Monitor> = self.cfg.monitors.iter()
            .filter(|m| self.last_run.get(&m.id).map(|t| t.elapsed().as_secs() >= m.interval_s.max(20)).unwrap_or(true))
            .cloned().collect();
        for m in due {
            self.last_run.insert(m.id, Instant::now());
            let r = check(&self.http, &m);
            if self.last_status.insert(m.id, r.status) != Some(r.status) { changed = true; }
            self.results.push(r);
        }
        changed
    }

    fn report(&mut self) -> Result<(), String> {
        let mut body = json!({ "samples": self.samples, "results": self.results });
        let with_info = self.info_sent.map(|t| t.elapsed().as_secs() > 3600).unwrap_or(true);
        if with_info { body["info"] = self.info(); }
        let res = self.http.post(&format!("{}/api/agent/report", self.server))
            .set("authorization", &format!("Bearer {}", self.token))
            .send_json(body);
        match res {
            Ok(r) => {
                if with_info { self.info_sent = Some(Instant::now()); }
                self.samples.clear();
                self.results.clear();
                if let Ok(cfg) = r.into_json::<Config>() { self.cfg = cfg; }
                Ok(())
            }
            Err(ureq::Error::Status(401, _)) => Err("token rejected (401)".into()),
            Err(e) => {
                if self.results.len() > 500 { self.results.drain(0..self.results.len() - 500); }
                Err(e.to_string())
            }
        }
    }
}

fn cfg_str<'a>(c: &'a Value, k: &str) -> Option<&'a str> { c.get(k).and_then(|v| v.as_str()) }

fn status_ok(code: u16, spec: Option<&str>) -> bool {
    spec.unwrap_or("200-399").split(',').any(|p| {
        let p = p.trim();
        match p.split_once('-') {
            Some((a, b)) => (a.parse().unwrap_or(0)..=b.parse().unwrap_or(0)).contains(&code),
            None => p.parse::<u16>().map(|n| n == code).unwrap_or(false),
        }
    })
}

fn check(http: &ureq::Agent, m: &Monitor) -> CheckResult {
    let timeout = Duration::from_millis(m.timeout_ms.clamp(1000, 60_000));
    let start = Instant::now();
    let mut r = CheckResult { id: m.id, status: 0, latency: None, msg: String::new() };
    match m.kind.as_str() {
        "http" | "keyword" => {
            let method = cfg_str(&m.config, "method").unwrap_or("GET");
            let mut req = http.request(method, &m.target).timeout(timeout);
            if let Some(h) = m.config.get("headers").and_then(|h| h.as_object()) {
                for (k, v) in h { req = req.set(k, v.as_str().unwrap_or_default()); }
            }
            let res = match cfg_str(&m.config, "body") { Some(b) if method != "GET" => req.send_string(b), _ => req.call() };
            let resp = match res { Ok(x) => Ok(x), Err(ureq::Error::Status(_, x)) => Ok(x), Err(e) => Err(e) };
            match resp {
                Ok(resp) => {
                    r.latency = Some(start.elapsed().as_millis() as u64);
                    let code = resp.status();
                    r.msg = format!("HTTP {code}");
                    r.status = if status_ok(code, cfg_str(&m.config, "expect_status")) { 1 } else { 0 };
                    if r.status == 1 {
                        if let Some(kw) = cfg_str(&m.config, "keyword") {
                            let mut text = String::new();
                            let _ = std::io::Read::read_to_string(&mut std::io::Read::take(resp.into_reader(), 1 << 20), &mut text);
                            let invert = m.config.get("keyword_invert").and_then(|v| v.as_bool()).unwrap_or(false);
                            if text.contains(kw) == invert { r.status = 0; r.msg = "keyword check failed".into(); }
                        }
                    }
                }
                Err(e) => r.msg = trim(&e.to_string(), 160),
            }
        }
        "tcp" => {
            let addr = m.target.trim_start_matches("tcp://");
            match addr.to_socket_addrs().map(|mut a| a.next()) {
                Ok(Some(sa)) => match TcpStream::connect_timeout(&sa, timeout) {
                    Ok(_) => { r.status = 1; r.latency = Some(start.elapsed().as_millis() as u64); r.msg = "connected".into(); }
                    Err(e) => r.msg = trim(&e.to_string(), 160),
                },
                Ok(None) => r.msg = "no address".into(),
                Err(e) => r.msg = trim(&e.to_string(), 160),
            }
        }
        "icmp" => {
            let host = m.target.trim_start_matches("icmp://");
            let secs = (timeout.as_secs() + 1).to_string();
            let ms = timeout.as_millis().to_string();
            let args: Vec<&str> = if cfg!(windows) { vec!["-n", "1", "-w", &ms, host] }
                else if cfg!(target_os = "macos") { vec!["-c", "1", "-t", &secs, host] }
                else { vec!["-c", "1", "-W", &secs, host] };
            match std::process::Command::new("ping").args(&args).output() {
                Ok(o) if o.status.success() => {
                    r.status = 1;
                    let out = String::from_utf8_lossy(&o.stdout);
                    r.latency = out.split("time=").nth(1)
                        .and_then(|s| s.split(|c: char| !(c.is_ascii_digit() || c == '.')).next())
                        .and_then(|s| s.parse::<f64>().ok()).map(|v| v as u64)
                        .or(Some(start.elapsed().as_millis() as u64));
                    r.msg = "echo reply".into();
                }
                Ok(o) => r.msg = trim(String::from_utf8_lossy(&o.stdout).trim(), 160),
                Err(e) => r.msg = trim(&e.to_string(), 160),
            }
        }
        other => r.msg = format!("unsupported type {other} on agent"),
    }
    if r.status == 1 {
        if let (Some(d), Some(l)) = (m.config.get("degraded_ms").and_then(|v| v.as_u64()), r.latency) {
            if l > d { r.status = 4; }
        }
    }
    let _ = &m.name;
    r
}

fn trim(s: &str, n: usize) -> String { s.chars().take(n).collect() }

#[cfg(windows)]
fn install_windows() {
    // A scheduled task running at boot as SYSTEM: works with a plain executable,
    // no service wrapper needed. Settings are stored next to the binary.
    let exe = std::env::current_exe().expect("exe path");
    let dir = exe.parent().unwrap();
    let server = std::env::var("VIGIL_SERVER").expect("set VIGIL_SERVER");
    let token = std::env::var("VIGIL_TOKEN").expect("set VIGIL_TOKEN");
    std::fs::write(dir.join("vigil-agent.env"), format!("VIGIL_SERVER={server}\nVIGIL_TOKEN={token}\n")).expect("write config");
    let status = std::process::Command::new("schtasks")
        .args(["/Create", "/F", "/RU", "SYSTEM", "/SC", "ONSTART", "/RL", "HIGHEST", "/TN", "VigilAgent", "/TR", &format!("\"{}\"", exe.display())])
        .status().expect("schtasks");
    if status.success() {
        let _ = std::process::Command::new("schtasks").args(["/Run", "/TN", "VigilAgent"]).status();
        println!("Installed scheduled task VigilAgent (runs at boot as SYSTEM).");
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "-V" || a == "--version") { println!("vigil-agent {VERSION}"); return; }
    load_env_file();
    #[cfg(windows)]
    if args.iter().any(|a| a == "--install") { install_windows(); return; }

    let server = std::env::var("VIGIL_SERVER").unwrap_or_default();
    let token = std::env::var("VIGIL_TOKEN").unwrap_or_default();
    if server.is_empty() || token.is_empty() {
        eprintln!("VIGIL_SERVER and VIGIL_TOKEN are required");
        std::process::exit(2);
    }
    let mut a = Agent::new(server, token);
    if args.iter().any(|x| x == "once") {
        std::thread::sleep(Duration::from_millis(500));
        a.sample();
        println!("{}", serde_json::to_string_pretty(&json!({ "info": a.info(), "sample": a.samples.last() })).unwrap());
        return;
    }
    let mut backoff = 5;
    loop {
        match a.fetch_config() {
            Ok(_) => break,
            Err(e) => { eprintln!("config: {e}; retrying in {backoff}s"); std::thread::sleep(Duration::from_secs(backoff)); backoff = (backoff * 2).min(300); }
        }
    }
    eprintln!("vigil-agent {VERSION}: report every {}s, sample every {}s, {} checks", a.cfg.report_s, a.cfg.sample_s, a.cfg.monitors.len());
    std::thread::sleep(Duration::from_millis(500)); // CPU usage needs two refreshes
    let mut last_sample = Instant::now() - Duration::from_secs(3600);
    let mut last_report = Instant::now();
    a.sample();
    let _ = a.report(); // first report right away so the machine shows up
    loop {
        let sample_every = Duration::from_secs(a.cfg.sample_s.clamp(5, 600));
        let report_every = Duration::from_secs(a.cfg.report_s.clamp(30, 3600));
        if last_sample.elapsed() >= sample_every { a.sample(); last_sample = Instant::now(); }
        let changed = a.run_checks();
        if changed || last_report.elapsed() >= report_every {
            if let Err(e) = a.report() { eprintln!("report: {e}"); }
            last_report = Instant::now();
        }
        std::thread::sleep(Duration::from_secs(1));
    }
}
