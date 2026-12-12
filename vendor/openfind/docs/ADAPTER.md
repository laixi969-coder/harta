# OpenFind 真实数据适配器协议

Harta 的高级 HTTP 适配器通过三个只读端点接入你已授权的抖音数据服务。草稿可导出，由账号持有人在平台上发布。

## 1. 接入步骤

1. 准备自己的数据服务，提供 `/health`、`/search` 和 `/comments`。
2. 在工作台「连接设置」填写公网 HTTPS 根地址和可选的 Bearer 令牌。Harta 管理员及独立本机版可填写回环地址，例如 `http://127.0.0.1:9000`。更换根地址会清除原服务令牌及本业务各账号的适配器 Cookie，可在同一次保存时填写新服务的凭据。
3. 添加平台账号，填写与服务当前登录身份一致的账号ID；根据数据源需要配置账号Cookie。
4. 点击“保存并测试连接”，返回合法健康响应后切换“真实模式”。
5. 发起搜索，在返回的作品上采集评论或创建草稿。

所有接口均为 **POST JSON**。如配置了服务令牌，会附加 `Authorization: Bearer <token>`。如配置了Cookie，Cookie会作为JSON字段传到你配置的服务。不要把凭证配置到不信任的远程地址；本地服务也可以直接管理自己的登录会话，从而不需要传入Cookie。

适配器直接请求所填的最终地址，遇到重定向即停止。每次请求限时 30 秒，响应正文上限为 8 MiB。采集可取消，翻页请求之间按界面选择等待，默认 1000 ms。服务应以非 2xx 状态表示失败，成功时返回符合协议的 JSON。

## 2. 健康检查：POST /health

测试连接时发送空对象。如果所选账号已配置 Cookie，请求包含该字段。

```json
{ "cookie": "可选会话" }
```

响应：

```json
{ "ok": true, "accountId": "your-account-id", "accountName": "我的品牌账号" }
```

健康检查仅验证连接。响应中的 `accountId` 和 `accountName` 均为可选字段。

## 3. 关键词搜索：POST /search

```json
{
  "keyword": "家居",
  "platform": "douyin",
  "limit": 100,
  "sort": "popular",
  "noteType": "all",
  "cursor": null,
  "cookie": "可选会话"
}
```

sort 可选 general/latest/popular。noteType 可选 all/image/video。cursor 首屏为 null，后续传上一次响应的 nextCursor。真实采集的 limit 为 1–100。

```json
{
  "items": [
    {
      "id": "note-unique-id",
      "title": "作品标题",
      "body": "完整正文，而不是凭空补全的摘要",
      "author": "作者昵称",
      "authorId": "user-unique-id",
      "platform": "douyin",
      "type": "image",
      "images": ["https://p3.douyinpic.com/example.jpg"],
      "cover": "https://p3.douyinpic.com/cover.jpg",
      "likes": 12800,
      "comments": 136,
      "saves": 2500,
      "publishedAt": "2026-10-17T10:00:00.000Z",
      "tags": ["家居", "生活灵感"],
      "url": "https://www.douyin.com/video/1234567890"
    }
  ],
  "nextCursor": "opaque-page-2"
}
```

末页返回 `nextCursor:null`。同一个ID会去重；重复游标会导致任务显式失败。用户选择图文/视频时，服务应过滤后返回相应类型。真实作品缺少图片应返回空数组，不能把封面截图当成全套素材。需要时，服务应先获取作品详情后返回完整正文和图片。

`source` 由 OpenFind 设为 live，数据服务无需传入。作品的 platform 必须为 douyin。数值应为非负数，不要返回“1.2万”等格式化文本。预览和打包通过服务端读取当前业务已保存的平台 CDN 链接。

## 4. 评论：POST /comments

```json
{ "noteId": "note-unique-id", "platform": "douyin", "includeReplies": true, "cursor": null, "cookie": "可选会话" }
```

```json
{
  "items": [
    {
      "id": "root-comment-id",
      "noteId": "note-unique-id",
      "parentId": null,
      "author": "小满",
      "authorId": "commenter-1",
      "body": "有上海的推荐吗？想了解一下",
      "region": "上海",
      "createdAt": "2026-10-17T11:00:00.000Z",
      "likes": 5
    },
    {
      "id": "reply-comment-id",
      "noteId": "note-unique-id",
      "parentId": "root-comment-id",
      "author": "小鱼",
      "authorId": "commenter-2",
      "body": "我也想了解，有报价吗",
      "region": "浙江",
      "createdAt": "2026-10-17T11:01:00.000Z",
      "likes": 2
    }
  ],
  "nextCursor": null
}
```

适配器负责组合一级评论和每个根评论的楼中楼分页。每条评论的 noteId 必须与请求一致。parentId 必须指向根评论或真实父评论，不能把所有回复扁平化成 ROOT。region 为平台公开显示的 IP 属地文字，不采集设备原始 IP。

## 5. 草稿发布

从工作台下载草稿素材后，由账号持有人在官方平台确认发布。适配器只需采集权限。

## 6. 错误契约

返回HTTP401/403用于登录或授权失败，429用于限流，5xx用于服务错误。OpenFind将保存错误日志、显示失败状态并保留已获取结果，不会在失败后偷偷回退到演示数据。不要在错误正文中输出明文凭证。

单次采集最多200个分页请求。遇到接口风控、重复游标或超时时应停止，修正数据服务或账号后重新发起。

## 7. 与已有平台工具的关系

可将现有的授权数据服务包装为上述三个端点。接入第三方服务时，需要将作品、评论和分页游标转换为本协议的字段。

## 8. 本项目内部API

| 方法与地址                                  | 用途                                               |
| ------------------------------------------- | -------------------------------------------------- |
| GET /api/state                              | 作品、评论、线索、草稿、任务、账号与非敏感设置快照 |
| POST /api/intent                            | 规则解析自然语言任务                               |
| POST /api/jobs                              | 创建搜索任务                                       |
| POST /api/jobs/:id/stop                     | 停止采集，保留已有结果                             |
| POST /api/comments/collect                  | 创建评论采集任务                                   |
| POST /api/leads/collect                     | 保存所选评论为去重线索                             |
| PATCH /api/leads/:id                        | 更新状态、备注和沟通话术                           |
| POST /api/drafts                            | 保存草稿，已发布草稿另存新ID                       |
| DELETE /api/drafts/:id                      | 删除本地草稿                                       |
| GET /api/drafts/:id/bundle                  | 下载图文草稿ZIP                                    |
| GET /api/accounts                           | 读取账号列表（无明文凭证）                         |
| POST /api/accounts                          | 添加独立账号及可选加密凭证                         |
| DELETE /api/accounts/:id                    | 删除账号，至少保留一个                             |
| GET/PUT /api/settings                       | 读取/保存连接设置（返回不含凭证）                  |
| POST /api/settings/test                     | 只读连接检查                                       |
| GET/POST /api/export/:kind?format=json或csv | 导出notes/comments/leads/drafts/jobs               |

大量结果导出使用POST请求体 `{"ids":["id1","id2"],"format":"json"}`，避免URL长度限制。ids为空数组时导出空结果；GET不传ids时导出该类型的全部数据。
