# 贡献与工程契约

本仓的规范都配一条可运行的检查（策略即代码）。改之前先读表：左边是契约，右边是执行它的命令。

| 契约 | 执行它 |
|---|---|
| 片段 ≤400 行、手写文件 ≤600 行、`lib/client.js` 必须等于片段拼接结果 | `npm run check:size` / `npm run build -- --check` |
| 同名定义不许跨半边重复、12 行以上重复块不许跨文件 | `npm run check:dup` |
| 距上次 `refactor:` 超过 40 条提交或 fix 占比过高 → 排一次重构 | `npm run check:refactor` |
| 文档相对链接必须存在、README ≤400 行、docs ≤600 行 | `npm run check:docs` |
| CHANGELOG 条目形式固定（见下节），带日期 + 提交 sha，版本号与首条一致 | `npm run check`（含 `check:release`） |
| 公开仓不许出现对话原话、本机绝对路径、私人规则文件 | `npm run check:privacy` |
| 注释只写契约不写叙述；文件头 ≤25 行、正文注释块 ≤8 行、单行 ≤120 字符 | `npm run check:prose` |
| 宿主目录与本仓是同一份（junction），不一致要报 | `npm run check:copies` |
| 行为与不变量的用例 | `npm test` |
| 以上全部 | `npm run check:all` |

## 更新版本的提示（形式契约）

- CHANGELOG 一条一行：`- **<x.y.z>**（YYYY-MM-DD，`<sha>`）：**<摘要>**`。冒号后的摘要（第一个句号前）必须加粗；没有对应提交写 `无 sha：<原因>`。
- 版本号只在 `package.json` 与 `CHANGELOG.md` 首条出现；两处必须一致。
- 面向用户的文案提到版本时只写 `（x.y.z 起）`，不写「x.y.z 之后新增」「新版新增」这类句子。
- 以上由 `npm run check`（`check:release`）与 `npm run lint:doc` 执行。

## 提交与发布

- 提交信息用 Conventional Commits：`feat(作用域): 摘要`、`fix(...)`、`docs(...)`、`refactor(...)`、`chore(...)`、`test(...)`。
- 一次提交一件事；按路径提交（`git add -- <paths>`），**不要** `git add -A`。
- 发版两段式：先提交代码，拿到 sha 后把 CHANGELOG 条目里的占位换成该 sha，再提交一次。
- 发版收尾三件套（缺一件不算发完）：`git tag -a vX.Y.Z -m "vX.Y.Z" <release sha> && git push origin vX.Y.Z`；`gh release create vX.Y.Z -R mengge237/dsh-composer-ease --notes-file <该条 CHANGELOG>`；`npm publish`。
- 发版前 `npm run check:all` 全绿，且 `test/real/last-run.json` 是对应版本的读数。
- 对外文字不用 emoji、不写别家产品名；提交到别人清单（如 awesome 列表）的条目只服从对方表格格式。

## 注释与文档口径

- 代码注释写契约与「为什么」，不写日期、第一人称、踩坑故事（那些属于 CHANGELOG）。
- 文档写当前状态，不写变更史；一条事实只在一个地方说，其余用相对链接指过来。
- `lib/fuzzy.js` 是 vendored 上游代码：注释、许可证头、缩进照原样保留，不参与批量改写。
- 单人维护：不做 CODEOWNERS、review 流程与多语言对照表；出现第二个维护者时再补。
