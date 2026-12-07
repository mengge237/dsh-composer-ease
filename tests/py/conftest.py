# -*- coding: utf-8 -*-
"""pytest 环境：起一个真宿主，给每个用例一个 Page。

取舍：
- 宿主按 session 复用（起一次十几秒，别按用例起）；端口取 DSH_TEST_PORT，默认 3085。
- token 从宿主启动日志读，测试代码里不落凭据。
- 插件开关由 profile 里的 junction 决定，环境变量 DSH_PLUGIN 只作标记，
  改名交给 tools/toggle_plugin.py，避免测试里隐式改盘。
"""

import os
import re
import socket
import subprocess
import time
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

PORT = int(os.environ.get('DSH_TEST_PORT', '3085'))
DSH_BIN = Path(os.environ['DSH_BIN']) if os.environ.get('DSH_BIN') else None
NODE = os.environ.get('DSH_NODE') or 'node'
PROFILE = os.environ.get('DSH_PROFILE', 'web')
LOG = Path(os.environ.get('TEMP', '.')) / 'dsh-pytest-host.log'


def _port_free(port):
    with socket.socket() as s:
        return s.connect_ex(('127.0.0.1', port)) != 0


@pytest.fixture(scope='session')
def host():
    if not _port_free(PORT):
        pytest.skip(f'端口 {PORT} 已占用：先停掉旧宿主再跑')
    if DSH_BIN is None:
        pytest.skip('未设置 DSH_BIN：指向 @deepseek-ai/dsh/lib/bin.js 再跑')
    if not DSH_BIN.exists():
        pytest.skip(f'找不到宿主 {DSH_BIN}')
    log = open(LOG, 'w', encoding='utf-8')
    proc = subprocess.Popen(
        [NODE, str(DSH_BIN), '--profile', PROFILE, '--port', str(PORT), '--no-open'],
        stdout=log, stderr=subprocess.STDOUT, cwd=str(Path.home()),
    )
    token = None
    deadline = time.time() + 90
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError('宿主启动失败，日志见 ' + str(LOG))
        text = LOG.read_text(encoding='utf-8', errors='ignore') if LOG.exists() else ''
        m = re.search(r'token=([A-Za-z0-9_.-]+)', text)
        if m:
            token = m.group(1)
            break
        time.sleep(1)
    if not token:
        proc.kill()
        raise RuntimeError('等不到 token，日志见 ' + str(LOG))
    yield {'url': 'http://127.0.0.1:%d/?token=%s' % (PORT, token), 'port': PORT}
    proc.terminate()
    try:
        proc.wait(timeout=15)
    except subprocess.TimeoutExpired:
        proc.kill()
    log.close()


CHROME = os.environ.get('DSH_CHROME', '')


def _chrome_path():
    if CHROME and Path(CHROME).exists():
        return CHROME
    cache = Path(os.environ.get('LOCALAPPDATA', '')) / 'ms-playwright'
    if cache.exists():
        for exe in sorted(cache.glob('chromium-*/chrome-win64/chrome.exe'), reverse=True):
            return str(exe)
    return None


@pytest.fixture(scope='session')
def browser():
    exe = _chrome_path()
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, executable_path=exe) if exe else pw.chromium.launch(headless=True)
        yield b
        b.close()


@pytest.fixture()
def page(browser, host):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900}, locale='zh-CN')
    p = ctx.new_page()
    p.goto(host['url'], wait_until='domcontentloaded')
    p.wait_for_selector('[data-composer-input]', timeout=40000)
    p.wait_for_timeout(3000)
    yield p
    ctx.close()
