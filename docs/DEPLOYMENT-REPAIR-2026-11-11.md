# Harta 生产 502 修复与上线验收

日期：2026-11-11（America/Los_Angeles）。规范域名：`https://www.harta.cn`。修复基于实际服务器状态和公网请求，不代表搜索引擎已经收录。

## 根因

生产 systemd 配置使用 `/usr/bin/node /opt/harta/server.mjs`，实际 Node 为 `v20.20.2`。应用依赖 `node:sqlite`，启动日志持续报 `ERR_UNKNOWN_BUILTIN_MODULE: No such built-in module: node:sqlite` 后退出。Nginx 日志同时显示无法连接 `127.0.0.1:5173`，所以所有页面返回 502。

交互终端已经通过 nvm 安装了 `v24.22.2`，但 systemd 没有使用它。项目代码已更新到价格页提交，问题不在缺少付款方式。

此外，生产服务未设置 `HARTA_PUBLIC_ORIGIN`，旧 Nginx 配置将 HTTP 与裸域直接转发应用，没有规范跳转。仅修 Node 会继续留下 Host 校验和索引配置问题。

## 已实施

1. 为 Harta 增加 systemd override，明确使用现有 `/home/ubuntu/.nvm/versions/node/v24.22.2/bin/node`，并同步子进程 PATH；不修改系统全局 Node。
2. 设置 `HARTA_PUBLIC_ORIGIN=https://www.harta.cn`。确认本机 Nginx 覆盖 `X-Real-IP` 后设置 `HARTA_TRUST_PROXY=loopback`。
3. 重启 Harta，确认 `ActiveState=active`、`SubState=running`，实际监听 `127.0.0.1:5173`。
4. HTTP 与 HTTPS 裸域 301 到 `https://www.harta.cn`，保留路径和查询参数。
5. 移除 Nginx 与应用重复、冲突的 `X-Frame-Options` / `X-Content-Type-Options`，保留应用按路由配置的保护与 HTTPS HSTS。没有放宽鉴权或关闭证书验证。
6. 修改 Nginx 后先运行 `nginx -t`，通过后 reload。修改前的 service 与 Nginx 配置保存在服务器 `/var/backups/harta-repair-20261112T065044Z/` 及 `/var/backups/harta-repair-20261112T065123Z/`。
7. 仓库增加 `scripts/check-runtime.mjs` 和 npm 启动前检查，明确报告 Node 版本、SQLite 或生产 origin 配置问题；systemd 目前通过明确指定合格 Node 恢复运行。新增检查脚本尚未部署到生产 service，后续可将它加入同一 Node 路径下的 `ExecStartPre`。

## 公网验收

| 项目 | 结果 |
| --- | --- |
| 首页、价格页、产品页、三篇指南 | 六页均返回 200 |
| 可索引页面 | 响应头及 HTML meta 均允许索引；各页只有一个 H1 与自指 canonical |
| JSON-LD | 服务端输出，JSON 可解析；包含 Organization、WebSite、SoftwareApplication、WebPage，内页包含 BreadcrumbList |
| robots.txt | 200，公开页允许抓取；保留 API、工作区、数据及分享路径限制；指向正确 sitemap |
| sitemap.xml | 200，只有六个规范 HTTPS www URL，不含登录、后台或客户数据 |
| llms.txt | 200，包含价格页和托管订阅说明 |
| 登录、注册 | 200，继续 noindex / nofollow / noarchive |
| 未登录读取 `/api/costs` | 401、no-store、noindex；不会公开费用记录 |
| HTTP www、HTTP 裸域、HTTPS 裸域 | 均 301，保留 `/pricing/?plan=solo` 等路径和参数 |
| Chrome 实际价格页 | 正确显示 99 / 299 / 799 元；个人版加 0.10 + 0.20 元显示 99.3 元，空输入禁用清单按钮；工作室版与 120 元预算显示 919 元 |
| 线上清单下载 | 实际下载经营版清单，校验合计 419 元、托管订阅说明及不会自动扣款/开通提示 |
| 已登录费用面板 | 待现有账号在浏览器登录后验收；没有为测试创建账号或重设密码 |

没有发起付费模型请求、平台采集、收款或支付测试。收款二维码仍按约定后续提供，不影响页面恢复。允许抓取不等于已经被 Google、百度或 AI 搜索收录；搜索平台的处理状态应在站长账户核对。

可重复执行 `npm run test:public-live` 进行只读公网检查，包含公开页面、匿名费用接口权限、抓取入口、规范跳转及 Googlebot/OAI-SearchBot 正文一致性，结果保存在 `output/production-audit/latest.json`。该命令不登录账号、不调用模型或采集服务、不提交付费操作。

本次该命令 18 项检查全部通过；本地 `npm run test:pricing` 的 21 项定向回归通过。运行时检查在本地通过，生产 service 已直接切换到实际验证过 SQLite 可用的 Node 24；本次不声称已将新增前置检查脚本接入生产 systemd。
