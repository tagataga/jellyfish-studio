# Jellyfish Studio

88 键网页钢琴与 PDF 乐谱架。支持双排／缩放键盘、延音和半踏板、示范曲和本地 MIDI、和弦与谱表、MIDI／PDF 导出。浏览器存储只保存本机偏好；本地导入的文件不上传。

## 本地运行

```sh
python -m http.server 8765 --bind 127.0.0.1 --directory web
```

打开 `http://localhost:8765/`，点「轻触进入演奏台」。首次请保持联网，让浏览器缓存外壳、示范 MIDI 和每个采样；采样未就绪前不要断网。普通局域网 HTTP 适合联调，不计入 iPad 主屏 PWA 的离线验证。实际离线与设备验证使用 HTTPS Preview。

开发验证（不属于站点构建）：

```sh
npm ci
npx playwright install
node --test tests/
node scripts/smoke.mjs --browser chromium
node scripts/smoke.mjs --browser firefox
node scripts/smoke.mjs --browser webkit
node scripts/ui-budget.mjs
```

## Cloudflare Pages Preview

经维护者批准后，发布范围只包含经核对的静态文件：

- 根目录为项目根；框架预设选无，构建命令留空，输出目录 `web`。
- 在 Pages 环境设置 `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`；不要把仓库脚本作为构建步骤。
- `web/_headers` 随静态目录发布。采样和示范 MIDI 是长期不可变缓存：替换内容必须换 URL，并更新清单/引用与 Service Worker 缓存世代；修改外壳时也要更新 `jf-shell-*` 的构建标识。
- 复核 [第三方说明](THIRD_PARTY_LICENSES.md)；不要上传旧本地预览中的素材、用户乐谱、工作文件或缓存。正式对外副本应随站点附上第三方告知和适用许可证。
- 取到实际 HTTPS Preview URL 后执行 `node scripts/check-deploy.mjs --url <https-preview>` 和 `node scripts/smoke.mjs --url <https-preview>`，再按 `docs/refactor/HANDOFF.md` 完成正式 M3。不能用本地测试替代远程响应头或真机验收。

代码许可见 [LICENSE](LICENSE)；第三方资产不自动受项目 MIT 许可覆盖。
