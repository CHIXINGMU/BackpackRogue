@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo BackpackRogue - 启动本地服务并打开浏览器...
echo 关闭此窗口即停止服务（端口被占用时会自动换下一个，实际地址看窗口里的输出）。
echo.
echo 手机同网段试玩：先运行  node tools\serve.mjs 8123 0.0.0.0
echo 然后用手机浏览器打开 http://电脑IP:8123/
echo.
node tools\serve.mjs 8123
pause
