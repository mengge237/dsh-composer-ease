# 原生与插件对照（真机实测）

两个 profile 状态各跑一次 `tests/py/test_probe.py`，再用 `compare.py` 并表：一次装着插件，一次把 `node_modules/dsh-composer-ease` 的 junction 改名摘掉，每次重起宿主。宿主 0.2.1-rc.4，六动作用 CDP `Input.insertText` 与真键盘各按需执行。

| 输入 | 摘掉插件 | 装着插件 |
|---|---|---|
| `(` | `(` | `()` |
| `"` | `"` | `""` |
| `（` | `（` | `()` |
| `fun` | `fun` | `fun` + 插件弹层 3 行 |
| `@` | 原生菜单 71 行 | 原生菜单 79 行 |
| `/` | 原生菜单 69 行 | 原生菜单 70 行 |

读数说明：

- 配对（`(` `"`）确实是插件补的，宿主原生不配对。
- 候选弹层是插件补的，宿主原生没有。
- `@` 与 `/` 原生就有菜单，插件只是同时把自己的弹层也画了出来（行数差不代表功能差异）。
- **全角括号 `（` 走输入法路径时曾把整段内容弄丢（只剩空行），已修：convert 分支改成原位替换**。这是缺陷，不是预期行为；`tests/py/test_composer_core.py` 里那条 xfail 正是它。

复跑：

```bash
cd tests/py
DSH_PLUGIN=on  python -m pytest test_probe.py -q
python ../../tools/toggle_plugin.py off   # 摘掉并重起宿主
DSH_PLUGIN=off python -m pytest test_probe.py -q
python ../../tools/toggle_plugin.py on    # 恢复并重起宿主
python compare.py
```
