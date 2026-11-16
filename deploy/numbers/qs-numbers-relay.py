#!/usr/bin/env python3
"""qs-numbers-relay: on the Oracle machine, passes one request for numbers to the counts address on the Quiz Space machine
(deploy/numbers/README.md).

systemd starts it for one connection on a local socket. It reads one line, checks it is one of the three requests it knows,
asks the counts address over the private link with the key it holds, and writes the answer back. Whoever asks never sees the key
and never reaches the Quiz Space machine itself.

    health
    day YYYY-MM-DD
    days YYYY-MM-DD YYYY-MM-DD
"""

import json
import os
import re
import sys
import urllib.error
import urllib.request

BASE = os.environ.get('QS_NUMBERS_URL', 'http://10.66.0.1:9391')
DAY = r'\d{4}-\d\d-\d\d'


def answer(value: dict) -> int:
    sys.stdout.write(json.dumps(value))
    sys.stdout.flush()
    return 0


def main() -> int:
    line = sys.stdin.buffer.readline(64).decode('ascii', 'replace').strip()
    if line == 'health':
        path = '/v1/health'
    elif m := re.fullmatch(r'day (%s)' % DAY, line):
        path = '/v1/day?date=' + m.group(1)
    elif m := re.fullmatch(r'days (%s) (%s)' % (DAY, DAY), line):
        path = '/v1/days?from=%s&to=%s' % (m.group(1), m.group(2))
    else:
        return answer({'error': 'bad request'})
    with open(os.path.join(os.environ['CREDENTIALS_DIRECTORY'], 'key')) as f:
        key = f.read().strip()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    request = urllib.request.Request(BASE + path, headers={'Authorization': 'Bearer ' + key, 'User-Agent': 'qs-numbers-relay'})
    try:
        with opener.open(request, timeout=185) as r:
            body = r.read(8_000_000)
    except urllib.error.HTTPError as e:
        try:
            detail = json.loads(e.read(4000)).get('error', '')
        except (ValueError, AttributeError):
            detail = ''
        return answer({'error': detail or 'the counts address answered %d' % e.code})
    except (urllib.error.URLError, OSError):
        return answer({'error': 'the counts address on the Quiz Space machine did not answer'})
    try:
        value = json.loads(body)
    except ValueError:
        return answer({'error': 'the counts address sent something that is not an answer'})
    return answer(value if isinstance(value, dict) else {'error': 'the counts address sent something that is not an answer'})


if __name__ == '__main__':
    sys.exit(main())
