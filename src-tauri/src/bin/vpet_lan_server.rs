#[path = "../codex_bridge.rs"]
mod codex_bridge;
#[path = "../mobile_gateway.rs"]
mod mobile_gateway;

use mobile_gateway::MobileGatewayController;
use std::time::Duration;

fn main() {
    let ctrl = MobileGatewayController::default();
    match ctrl.start(None) {
        Ok(st) => {
            println!("======================================================");
            println!("📱 VPet-GPT 手机版局域网网关已启动！");
            println!("👉 手机与电脑连接同一 Wi-Fi 后，用 iPhone Safari 或安卓浏览器打开：");
            println!("   {}", st.url);
            println!("💡 在手机浏览器点击「分享 -> 添加到主屏幕」即可作为全屏 App 使用！");
            println!(
                "🔑 电脑免 Key ChatGPT 登录态共享: {}",
                if st.codex_ready { "已就绪 ✅" } else { "未检测到 ~/.codex 登录" }
            );
            println!("======================================================");
            loop {
                std::thread::sleep(Duration::from_secs(3600));
            }
        }
        Err(e) => {
            eprintln!("启动手机局域网服务失败: {e}");
            std::process::exit(1);
        }
    }
}
