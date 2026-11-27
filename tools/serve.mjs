// 极简静态服务器：只为本地跑 BackpackRogue 用，无任何依赖。
// 用法： node tools/serve.mjs [端口] [监听地址] [--no-open]
//   端口默认 8123，浏览器打开 http://127.0.0.1:8123/
//   想用手机玩： node tools/serve.mjs 8123 0.0.0.0
//   不想自动弹浏览器： 末尾加 --no-open
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PORT = Number(process.argv[2] || 8123);
// 第三个参数可能是地址，也可能是 --no-open，别把开关当主机名（踩过：ENOTFOUND --no-open）
const HOST = process.argv.slice(3).find((a) => !a.startsWith("-")) || "127.0.0.1";
const OPEN = !process.argv.includes("--no-open");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const abs = resolve(join(ROOT, normalize(rel)));
    // 防目录穿越：必须落在项目根目录内
    if (abs !== ROOT && !abs.startsWith(ROOT + sep)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    const st = await stat(abs);
    if (st.isDirectory()) {
      res.writeHead(302, { Location: rel.replace(/\/?$/, "/") }).end();
      return;
    }
    const body = await readFile(abs);
    res.writeHead(200, {
      "Content-Type": MIME[extname(abs).toLowerCase()] || "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": "no-cache",
    });
    res.end(body);
  } catch (err) {
    if (err && err.code === "ENOENT") res.writeHead(404).end("not found");
    else res.writeHead(500).end("server error");
  }
});

// 端口被占用就顺延（同族项目常驻 8123 时很常见），监听回调只挂一次
let tries = 0;
server.on("listening", () => {
  const port = server.address().port;
  console.log(`BackpackRogue 已启动： http://127.0.0.1:${port}/`);
  if (HOST !== "127.0.0.1") console.log(`手机同 Wi-Fi 访问： http://<本机内网IP>:${port}/`);
  console.log("按 Ctrl+C 停止。");
  if (OPEN) {
    const url = `http://127.0.0.1:${port}/`;
    const cmd = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
      : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
    try { spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true }).unref(); } catch { /* 打不开就算了 */ }
  }
});
server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE" && tries < 9) {
    tries++;
    console.log(`端口 ${PORT + tries - 1} 被占用，换 ${PORT + tries} 试试。`);
    server.listen(PORT + tries, HOST);
    return;
  }
  console.error("启动失败：", err && err.message);
  process.exit(1);
});
server.listen(PORT, HOST);
