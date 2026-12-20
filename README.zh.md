---
description: "给 DSH Web 输入框补上配对与补全：括号引号自动成对、选中即包一层，候选取自草稿、对话、工作区文件与语言词表。"
kind: "package-reference"
---

# dsh-composer-ease

[English](README.md) | 中文

## 这是什么

一个 DSH Web 输入框的插件。打字时配对括号与引号，选中一段后打左符号就整段包住，另外提供一个候选弹层，来源是草稿、对话、工作区文件与语言词表。

## 安装

```bash
dsh plugin --profile web add "github:mengge237/dsh-composer-ease#main"
dsh web
```

第二行重启 Web UI，浏览器侧那半边才进 boot 图。卸载用 `dsh plugin --profile web remove dsh-composer-ease`。

桌面版有自己的插件管理入口，且 CLI 会拒绝 `--profile desktop`。开发时浏览器半边每次请求都从盘上读，刷新页面即生效；服务端半边要重启 `dsh web`。

## 行为

| 动作 | 触发 | 结果 |
|---|---|---|
| 配对 | `(` `[` `{` `"` `'` 以及对应的全角 | 补上右半边，光标停在两符之间；路径或标识符之后、以及光标后已有文字时不配对 |
| 包住 | 有选区时打左符号 | 把选区括起来，仅单行 |
| 越过闭符 | 光标后已有闭符时再打它 | 只落一个 |
| 删掉一对 | 在 `()` 中间按退格 | 两边一起删 |
| 出候选 | 打满两个字，或按 `Ctrl+Space` | 弹层：草稿词、对话词、工作区文件、模型 id、片段、语言词表 |
| 接受 | `Tab` 或点击 | 回车仍是发送键 |
| 收起 | `Esc`，或 `Left` `Right` `Home` `End` | 方向键只移动光标 |
| 全角输入 | 输入法打出 `（` | 落成 `(` |
| 历史搜索 | 在输入框上按 `Ctrl+R` | 浮层里输入即筛历史，`↑` `↓` 或再按 `Ctrl+R` 翻匹配，`Enter` 或 `Tab` 填回草稿，`Esc` 取消；别的输入历史插件已接管这个键时让路 |
| 提示词库 | `/` 菜单里选「保存当前草稿为提示词」 | 存过的提示词出现在 `/` 菜单（`提示词：<名字>`），选中即插入草稿；同名覆盖 |
| 回合后建议 | 一轮回答结束、且输入框为空 | 把历史「下一步」或上一步之后的建议贴成灰字，`Tab` 接受，`Esc` 忽略 |
| `@` 引用 | 打 `@` | 交给宿主官方 `@file` / `@session` 菜单，插件不再叠自己的候选 |

排序：先草稿，再对话，最后是你最近接受过候选的语言词表。

## 设置

设置 → 插件 → 本插件那一行，九项：

| 项 | 默认 | 作用 |
|---|---|---|
| 引号模式 | 自动补对 | 或改为只标红未闭合的引号 |
| 候选类型 | 全开 | 可只留词，或全部关掉 |
| 全角括号 | 打成半角 | 或保持全角 |
| 行内建议 | 关 | 把最佳候选画成灰字，不弹菜单 |
| 词典兜底 | 开 | 只在草稿没有候选时才查词典 |
| 严格配对 | 关 | 引号必须前后成对 |
| 签名提示 | 关 | 打左括号后显示函数签名 |
| 提示词变量 | 关 | 打分号给剪贴板、今天日期与选中文本 |
| 重置 | 无 | 把上面几项恢复默认 |

## 数据

浏览器半边是纯 DOM，不碰宿主编辑器的数据模型。服务端半边只提供两条只读回环路由（`/dsh-composer-ease/words` 与 `/dsh-composer-ease/symbols`），过回环信任围栏，不往盘上写任何东西。 输入历史（最多 50 条）与提示词库（最多 60 条）只存在浏览器 localStorage，不上报。

## 反馈

到 <https://github.com/mengge237/dsh-composer-ease/issues> 开 issue，附上 DSH 版本与你用的 profile。

## 开发

```bash
npm run build      # 片段拼成 lib/client.js
npm test           # 离线套件，不联网
npm run check:all  # 结构、重复、预算、文档、隐私、散文、提交信息
```

对着真宿主跑：`node test/real/matrix.mjs "<带 token 的地址>" 1 --verbose`。

## 已知限制

实测过的限制列在 [docs/boundaries-and-implementation.md](docs/boundaries-and-implementation.md)，其中包括换行后打全角引号那一档。

## 来源与许可

MIT，见 [LICENSE](LICENSE)。借用自其它开源项目的数据与算法，逐条登记了提交号与许可证，见 [THIRD-PARTY.md](THIRD-PARTY.md)。
