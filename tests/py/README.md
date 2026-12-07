# pytest 环境

真机 UI 测试用 pytest 管，跑在真实宿主上（不是 mock）。Python 侧只依赖 `pytest` 与 `playwright`。

## 前置

```bash
python -m pip install pytest playwright
```

浏览器复用本机已有的 Chromium（`%LOCALAPPDATA%\\ms-playwright\\chromium-*/chrome-win64/chrome.exe`），
不用再跑 `playwright install`。也可用 `DSH_CHROME` 指定可执行文件。

## 跑

```bash
cd tests/py
python -m pytest -q                     # 全套
python -m pytest test_composer_core.py -q   # 只跑行为断言
```

环境变量：

| 变量 | 默认 | 作用 |
|---|---|---|
| `DSH_TEST_PORT` | 3085 | 测试宿主端口 |
| `DSH_PROFILE` | web | 用哪个 profile 起宿主 |
| `DSH_BIN` | 必填 | 指向 `@deepseek-ai/dsh/lib/bin.js`；未设置则跳过全部用例 |
| `DSH_NODE` | `node` | node 可执行文件 |
| `DSH_CHROME` | 自动找 | Chromium 可执行文件 |
| `DSH_PLUGIN` | unknown | 仅作结果文件名标记（on/off） |

## 装 / 摘插件做对照

```bash
python tools/toggle_plugin.py status    # 看当前状态
python tools/toggle_plugin.py off       # 摘掉（junction 改名），重启宿主
DSH_PLUGIN=off python -m pytest test_probe.py -q
python tools/toggle_plugin.py on        # 恢复，重启宿主
DSH_PLUGIN=on python -m pytest test_probe.py -q
python compare.py                       # 两张表并成一张
```

## 约定

- 宿主按 session 起一次（约 20 秒），不要按用例起。
- token 从宿主启动日志读，测试代码里不写凭据。
- 输入前先确认点得到（`helpers.clickable_point`）：rect 有尺寸不等于能交互，实测有被浮层挡住的情况。
- 全角字符必须走 CDP `Input.insertText`，物理键打不出来。

## 已知缺口

`test_fullwidth_bracket_turns_halfwidth` 目前 xfail：CDP 插入的全角字符在这套夹具上落不进 Lexical，待查。
