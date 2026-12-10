# 客户端与运营后台发布

客户端包括官网、工作台和内嵌获客工作区。运营后台包括运营看板、账号与审计、团队概览、全站模型与研究数据源。每端有独立构建产物、版本目录和当前版本指针。两个域名由反向代理转给同一个 Harta 服务，沿用现有用户、数据和后台任务。

## 首次切换

以下使用示例域名和目录。在构建机器与发布机器使用相同的客户端域名，构建产物包含对应的 canonical、站点地图和索引策略。

```sh
export HARTA_PUBLIC_ORIGIN=https://www.harta.cn
export HARTA_ADMIN_ORIGIN=https://admin.harta.cn
export HARTA_FRONTEND_RELEASES=/srv/harta-frontends

npm run build:client -- client-001
npm run publish:client -- client-001
npm run build:admin -- admin-001
npm run publish:admin -- admin-001
```

1. 在安装好项目依赖的构建检出目录运行构建。客户端构建会从源码编译内嵌获客工作区。版本号在各自应用内唯一。
2. 使用单独构建机时，将对应的 `client/versions/<版本>` 或 `admin/versions/<版本>` 完整传入发布机同一目录结构，再在发布机运行对应的 `publish` 命令。只传新版本目录，保留现有版本和指针。发布命令核对文件摘要后原子切换。
3. 为后台域名配置 DNS 和 TLS。将该域名的所有路径转给现有 Harta 服务，保留原始 Host、Cookie 和请求 Origin。可复用产品域名的反向代理设置；后台域名需要自己的 TLS 站点，避免被产品域名的规范跳转接走。[反向代理配置示例](native/SECURITY.md)
4. 将上面三个环境变量加入现有 API 服务的进程配置。首次安装支持双端发布的服务代码时，按原有流程重启一次。API 进程需要对发布目录有读取和遍历权限。后台域名首页和原产品地址的 `/admin` 都能进入运营后台，管理员在后台域名单独登录。开发时可直接运行 `npm run dev`，在同一来源访问 `/` 和 `/admin`。默认版本目录是项目下的 `.harta-releases`，各端首次发布前读取源码。显式指定发布根目录后，服务只提供已发布版本。

## 日常发布和回滚

例如仅发布一次运营后台改动，验证后回到上一版：

```sh
npm run build:admin -- admin-002
npm run publish:admin -- admin-002
npm run rollback:admin -- admin-001
```

客户端使用 `build:client`、`publish:client` 和 `rollback:client`。在发布机保留同一套环境变量，使用 `readlink "$HARTA_FRONTEND_RELEASES/admin/current"` 或 `readlink "$HARTA_FRONTEND_RELEASES/client/current"` 查看生效版本。页面从对应版本读取 JS、CSS 和图片；应保留仍有打开页面使用的旧版本。日常前端发布和回滚都在线切换，无需重启 API。

## 共用 API 的变更顺序

运营后台通过同源的 `/api/admin/*` 访问管理接口；登录和退出使用共用认证接口。旧版管理接口继续按原权限工作。修改 API 时先上线可同时服务新旧前端的接口，再发布使用新字段或接口的前端。回滚前端会恢复页面版本，已保存的账号、模型配置和业务数据继续生效。

运行 `npm run test:frontend-release-ui` 可在两个本地域名演练构建、发布、回退和权限校验。该检查打开客户的内容创作表单，切换两个前端的版本，并验证草稿内容以及另一端的当前版本。
