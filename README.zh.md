---
description: "给 DSH Web 输入框补上配对与补全：括号引号自动成对、选中即包一层，候选取自你正在写的草稿与对话。"
kind: "package-reference"
---

# dsh-composer-ease

[English](README.md) | 中文

## 这是什么

补上 DSH Web 输入框缺的那一段：标点自己配平，候选来自你正在写的内容。

- 括号引号自动成对、光标落在中间；选中一段再打左符号就整段包住；光标后已有闭符时只落一个。
- 打满两个字或按 `Ctrl+Space` 出候选：草稿词、工作区文件、模型 id、片段与语言词表。
- 输入法打出的全角括号落成半角，一句话里不会 `（` 与 `(` 混着用。

## 安装

```bash
dsh plugin --profile web add "github:mengge237/dsh-composer-ease#main"
dsh web
```

第二行重启 Web UI，浏览器侧那半边才进 boot 图。卸载用 `dsh plugin --profile web remove dsh-composer-ease`。

桌面版有自己的插件管理入口，`dsh plugin --profile desktop` 会被 CLI 拒绝。开发时浏览器半边每次请求都从盘上读（刷新页面即可生效），服务端半边要重启 `dsh web`。

## 它会做什么

| 动作 | 触发 | 行为 |
|---|---|---|
| 自动配对 | `(` `[` `{` `"` `'` 以及对应的全角 | 光标落在中间；路径或标识符后、以及光标后已有文字时不配对 |
| 包住选区 | 有选区时打左符号 | `文字` 变成 `(文字)`；仅单行选区 |
| 越过闭符 | 光标后已有闭符时再打它 | 只落一个，不会重复 |
| 删掉空对 | 在 `()` 中间按退格 | 两边一起删 |
| 出候选 | 打满两个字，或按 `Ctrl+Space` | 弹层：草稿词、工作区文件、模型 id、片段与语言词表 |
| 接受 | `Tab` 或点击 | 回车仍是发送键 |
| 收起 | `Esc`，或 `Left` `Right` `Home` `End` | 方向键只移动光标 |
| 全角输入 | 输入法打出 `（` | 落成 `(` |

排序先看草稿，再看当前对话，最后参考你最近接受过的语言词表。

## 设置

设置 → 插件 → 本插件那一行，一共九项：

| 项 | 默认 | 改什么 |
|---|---|---|
| 引号模式 | 自动补对 | 或只标红未闭合的引号 |
| 候选类型 | 全开 | 可只留词，或全部关掉 |
| 全角括号 | 打成半角 | 或保持全角 |
| 行内建议 | 关 | 把最佳候选画成灰字，不弹菜单 |
| 词典兜底 | 开 | 草稿里没词时才查词典 |
| 严格配对 | 关 | 引号必须前后成对 |
| 签名提示 | 关 | 打左括号时显示函数签名；这是编辑器习惯，而输入框主要用来下指令 |
| 提示词变量 | 关 | 打分号给剪贴板、今天日期与选中文本；触发符容易被忽略，所以默认关 |
| 重置 | 无 | 把上面几项恢复默认 |

## 数据与隐私

浏览器半边是纯 DOM，不碰宿主编辑器的数据模型。服务端半边只提供两条只读回环路由（`/dsh-composer-ease/words` 与 `/dsh-composer-ease/symbols`），过回环信任围栏，不往盘上写任何东西。

## 反馈

问题与想法提到 <https://github.com/mengge237/dsh-composer-ease/issues>，请附上 DSH 版本与你用的 profile。

## 开发与测试

```bash
npm run build      # 片段拼成 lib/client.js
npm test           # 离线套件，不联网
npm run check:all  # 结构、重复、预算、文档、隐私、散文、提交信息
```

对着真宿主跑：`node test/real/matrix.mjs "<带 token 的地址>" 1 --verbose`。

## 边界

实测过的限制（跨行包选、输入法行为、插入边界）列在 [docs/boundaries-and-implementation.md](docs/boundaries-and-implementation.md)。

## 出处与许可

MIT。借用自其它开源项目的数据与算法，逐条登记了提交号与许可证，见 [THIRD-PARTY.md](THIRD-PARTY.md)。

## 许可证

MIT，见 [LICENSE](LICENSE)。
