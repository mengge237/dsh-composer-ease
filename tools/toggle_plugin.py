#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把 web profile 里的本插件 junction 改名，用来做「装 / 摘」对照。

用法：python tools/toggle_plugin.py on|off|status
"""

import os
import sys
from pathlib import Path

PROFILE = Path(os.environ.get('DSH_PROFILE_DIR', str(Path.home() / '.dsh' / 'profiles' / 'web')))
NAME = 'dsh-composer-ease'
LIVE = PROFILE / 'node_modules' / NAME
OFF = PROFILE / 'node_modules' / (NAME + '.off')


def status():
    print('live=%s off=%s' % (LIVE.exists(), OFF.exists()))


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ('on', 'off', 'status'):
        print(__doc__)
        return 2
    action = sys.argv[1]
    if action == 'status':
        status()
        return 0
    if action == 'off':
        if not LIVE.exists():
            print('插件本来就不在：%s' % LIVE)
            return 1
        LIVE.rename(OFF)
        status()
        print('已摘掉；重启宿主后再跑探测')
        return 0
    if not OFF.exists():
        print('没有可恢复的 .off：%s' % OFF)
        return 1
    OFF.rename(LIVE)
    status()
    print('已恢复；重启宿主后再跑探测')
    return 0


if __name__ == '__main__':
    sys.exit(main())
