//! Node 서버를 자식 프로세스로 띄우고 그 주소로 창을 연다. 앱의 상태와 작업자는 서버에 있다.
use std::{
    fs,
    io::{BufRead, BufReader},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{Mutex, mpsc},
    thread,
    time::{Duration, Instant},
};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, webview::NewWindowResponse};

struct Server(Mutex<Option<Child>>);

impl Server {
    /// 표준 입력을 닫으면 서버가 작업자 CLI를 정리하고 끝난다. 바로 강제 종료하면 CLI가 남는다.
    fn stop(&self) {
        let Some(mut child) = self.0.lock().unwrap().take() else { return };
        drop(child.stdin.take());
        let deadline = Instant::now() + Duration::from_secs(8);
        while Instant::now() < deadline {
            if matches!(child.try_wait(), Ok(Some(_))) {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// 번들에 넣은 Node(externalBin)를 먼저 쓴다. Finder에서 실행하면 셸의 PATH가 없으므로 흔한 설치 위치도 찾는다.
fn find_node() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("AGENT_CHAT_NODE_BIN") {
        return Some(path.into());
    }
    let bundled = std::env::current_exe().ok()?.with_file_name("node");
    if bundled.is_file() {
        return Some(bundled);
    }
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    dirs.push("/opt/homebrew/bin".into());
    dirs.push("/usr/local/bin".into());
    if let Some(home) = std::env::var_os("HOME") {
        let mut nvm: Vec<(Vec<u32>, PathBuf)> = fs::read_dir(PathBuf::from(home).join(".nvm/versions/node"))
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                let version = name.trim_start_matches('v').split('.').filter_map(|n| n.parse().ok()).collect();
                (version, e.path().join("bin"))
            })
            .collect();
        nvm.sort();
        dirs.extend(nvm.into_iter().rev().map(|(_, dir)| dir));
    }
    dirs.into_iter().map(|d| d.join("node")).find(|p| p.is_file())
}

fn start_server(app: &tauri::App) -> Result<(Child, String), Box<dyn std::error::Error>> {
    let resources = app.path().resource_dir()?;
    let logs = app.path().app_log_dir()?;
    fs::create_dir_all(&logs)?;
    let log = logs.join("server.log");
    let node = find_node().ok_or("Node.js를 찾지 못했습니다. Node 20 이상을 설치하세요.")?;
    let mut child = Command::new(node)
        .arg(resources.join("server/index.mjs"))
        .env("AGENT_CHAT_WEB_DIR", resources.join("web"))
        // 0이면 서버가 지난번 포트를 다시 쓴다.
        .env("AGENT_CHAT_PORT", "0")
        .env("AGENT_CHAT_EXIT_ON_STDIN_CLOSE", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(fs::File::create(&log)?)
        .spawn()?;
    let output = BufReader::new(child.stdout.take().ok_or("서버 출력이 없습니다.")?);
    let (sender, receiver) = mpsc::channel();
    // 주소를 받은 뒤에도 계속 읽어야 파이프가 차서 서버가 멈추지 않는다.
    thread::spawn(move || {
        for line in output.lines().map_while(Result::ok) {
            if let Some(url) = line.strip_prefix("AGENT_CHAT_READY ") {
                let _ = sender.send(url.to_owned());
            }
        }
    });
    match receiver.recv_timeout(Duration::from_secs(20)) {
        Ok(url) => Ok((child, url)),
        Err(error) => {
            let _ = child.kill();
            Err(format!("서버를 시작하지 못했습니다({error}). {}를 확인하세요.", log.display()).into())
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Server(Mutex::new(None)))
        .setup(|app| {
            // 개발 모드에서는 beforeDevCommand가 서버를 띄운다.
            let url = match (tauri::is_dev(), app.config().build.dev_url.clone()) {
                (true, Some(url)) => url,
                _ => {
                    let (child, url) = start_server(app)?;
                    *app.state::<Server>().0.lock().unwrap() = Some(child);
                    url.parse()?
                }
            };
            let title = app.config().product_name.clone().unwrap_or_default();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title(title)
                .inner_size(1440.0, 900.0)
                .min_inner_size(960.0, 640.0)
                // 웹뷰는 target="_blank" 링크를 스스로 열지 않는다. 로그인 동의 화면은 시스템 브라우저에서 연다.
                .on_new_window(|url, _| {
                    if url.scheme() == "https" {
                        let opener = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
                        let _ = Command::new(opener).arg(url.as_str()).spawn();
                    }
                    NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("앱을 시작하지 못했습니다")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<Server>().stop();
            }
        });
}
