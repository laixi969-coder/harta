# 创作原文与成品评测

运行 `node scripts/evaluate-creation-evidence.mjs` 可检查培训、家装、电商三组问题。每组将唯一依据分别放在文首、中段、文末，混入近似规格、过期条款、已归档材料及其他业务的记录。程序核对前五段的原句、适用例外、文档版本和字符位置，再用成稿中新出现的承诺发起第二次检索。传播、获客与成交使用独立目标。离线输出中 `issues: null` 表示未请求模型。

使用 `node scripts/evaluate-creation-evidence.mjs --live` 会对同一批合成材料调用当前模型写稿、核对成稿及预置的错误承诺，并消耗模型额度。只运行需要复验的模型任务时，原有制作矩阵还可用 `node scripts/check-content-matrix-live.mjs 17` 按序号执行。场景 1–16 保留原来的编号，17–32 覆盖传播与成交。付费运行由操作者选择。

可在现有 Promptfoo 工作流使用 `evals/creation/promptfooconfig.json`。默认使用本地规则。`HARTA_CREATION_EVAL_LIVE=1` 启用真实模型分支。报告中应标明执行模式。自动检查反映原文检索、隔离及审读表现，经营者采用和发布后效果需实际观察。

## 离线盲评

为本地服务、电商品牌、知识服务各准备一组获授权资料。每题共用一份 `brief`，锁定平台、目标、形式（`image` 或 `video`）、素材版本和制作条件。素材只写可向评审者展示的名称和版本，原件由组织者核对。两份正文去除暴露版本的批注。下例展示 `pairs.json` 的一组输入。

```json
[{
  "id": "shop-1",
  "topic": "柜门为什么关不上？",
  "brief": {
    "platform": "抖音",
    "goal": "有效客资",
    "format": "video",
    "materials": ["柜门实拍 v2", "收纳盒尺寸表 v1"],
    "conditions": "单人用手机拍摄，可使用卷尺和收纳盒"
  },
  "baseline": "选盒子记得量柜内尺寸。",
  "candidate": "关门时先看盒盖碰门还是盒身卡铰链。卡铰链就量铰链旁的净宽。"
}]
```

把输入文件换成 `--synthetic` 可练习完整流程。旧版四字段输入和已有记录仍支持原有选择和用时解盲，缺少 `brief` 的旧输入不作条件一致的验收。

```bash
node scripts/creation-blind-review.mjs prepare pairs.json blind-round
```

- 经营者只看 `创作盲评.html`。先选首稿，允许相当、都不采用或跳过。两份都弃用时填写理由。按匿名编号核对实际图文下载包，或分别试拍开场与答案镜头。改稿、实拍、补拍分钟可计时或手填。未测留空，明确没用时填 0。
- 陌生读者每人只看 `读者反馈-A.html` 或 `读者反馈-B.html` 之一。页面只展示分到的正文，读者用自己的话写一条具体判断。按原话核对是否理解核心答案，不能把有填写当成理解正确。
- 每题独立随机分配 A/B。仅组织者保留 `分组密钥.json`，收回评审者主动下载的记录后分别解盲。工具核对题目、共用条件及稿件版本，记录由人填写。只有实际经营者和读者的评审可作效果证据。

```bash
node scripts/creation-blind-review.mjs decode blind-round/分组密钥.json 评审记录.json 经营者结果.json
node scripts/creation-blind-review.mjs decode blind-round/分组密钥.json 读者反馈-A.json 读者结果-A.json
```

## 平台成稿对照

同一组虚构的厨房收纳资料、题目、候选和写作响应，分别通过历史版本 `afd7671` 与当前的一键生成入口。题目是「盒子放得进，为什么柜门关不上？」。两版都先教读者慢慢合上柜门，辨认碰撞点，盒身顶到铰链时量可用净宽。

| 合成成稿 | 读者看到的最后一句 |
| --- | --- |
| 历史版本 | 欢迎私信咨询。 |
| 当前版本，商家已确认平台私信入口 | 如果柜门还会卡住，私信说一下，是盒盖碰到门边，还是盒身顶到铰链？ |

用 `npx vitest run lib/creative-flow.test.mjs lib/lead-delivery.test.mjs lib/growth-workspace.test.mjs` 复验。对照覆盖小红书获客图文正文及末页、抖音传播兼获客视频正文及末镜、可复制成稿和视频行动提示。其他回归覆盖没有可用入口时改用现场自查、保留手写字段及传播目的。写作和事实审读响应由夹具固定，经营者选稿、改稿与拍摄用时、实际咨询结果待真实使用后填写。
