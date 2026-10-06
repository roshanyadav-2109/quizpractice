# Java runner

Compiles and runs Java programs for OPPE Java questions. It runs beside the app on the VPS and
listens on `127.0.0.1:4100` only. The app reaches it through `/api/code/java`, which needs a
signed-in user and allows one run per person at a time.

Every other language (Python, SQL, C, bash) runs in the student's browser. Java is the exception
because a JVM does not fit in a browser tab.

## How a run works

1. The program is compiled once and the classes are kept for two minutes, keyed by the source.
   A Submit therefore runs `javac` once, not once per test.
2. Each test then runs in a fresh folder holding that test's files. The classes are mounted
   read-only.
3. `javac` and `java` run inside bubblewrap:
   - no network
   - a read-only system
   - only the job folder is writable
   - their own process session
4. Limits on each program:
   - 256 MB of heap
   - the question's time limit, at most 15 s
   - 1 MB of output
5. Limits on the whole service: at most two jobs at once and 30 waiting. Beyond that it answers
   "busy". The `java-runner.slice` caps it at 60% of one core and 900 MB, apart from the app's
   own slice.

Measured locally:

| Run | Time |
|---|---|
| First run of a program (compile and run) | about 0.6 s |
| Each further test of the same program | about 0.12 s |

## Setup on the VPS (done on 2026-10-06)

```sh
apt-get install -y openjdk-17-jdk-headless bubblewrap
useradd --system --home /srv/java-runner --shell /usr/sbin/nologin javarun
mkdir -p /srv/java-runner/jobs && chown root:root /srv/java-runner && chown javarun:javarun /srv/java-runner/jobs && chmod 700 /srv/java-runner/jobs
cp server.mjs /srv/java-runner/                      # owned by root: the runner must not be able to change its own code
umask 077; echo "RUNNER_KEY=$(openssl rand -hex 32)" > /srv/java-runner/env; umask 022
cp java-runner.service java-runner.slice /etc/systemd/system/

# The hardening: the runner cannot see the other sites, has no capabilities and no network, and its job
# folders live on a 256 MB RAM disk so a program that writes without end cannot fill the server's disk.
mkdir -p /etc/systemd/system/java-runner.service.d
cp java-runner-hardening.conf /etc/systemd/system/java-runner.service.d/hardening.conf
sed "s/JAVARUN_UID/$(id -u javarun)/; s/JAVARUN_GID/$(id -g javarun)/" java-runner-jobs.mount \
  > "/etc/systemd/system/$(systemd-escape --path --suffix=mount /srv/java-runner/jobs)"
systemctl daemon-reload
systemctl enable --now "$(systemd-escape --path --suffix=mount /srv/java-runner/jobs)" java-runner
curl -s 127.0.0.1:4100/health
```

Do not turn on `ProtectKernelTunables`, `ProtectKernelModules`, `ProtectKernelLogs`, `ProtectControlGroups`,
`ProtectClock` or `ProtectHostname` in the hardening file: with any of them on, bubblewrap cannot mount its own
`/proc` and every run fails with "Can't mount proc". Do not drop the RAM disk either: without it a program can
write to the server's real disk.

Then add two lines to the app's settings file, using the same key as `/srv/java-runner/env`, and
restart the app:

```sh
JAVA_RUNNER_URL=http://127.0.0.1:4100
JAVA_RUNNER_KEY=<the RUNNER_KEY>
```

Before opening it to students, check that the sandbox holds:
- a program that opens a socket fails
- a program that writes to `/srv` fails
- a fork bomb is stopped
- `while (true) {}` is killed at the time limit

## Local testing (Windows, no sandbox)

```sh
RUNNER_KEY=dev RUNNER_SANDBOX=none node deploy/java-runner/server.mjs
```

With that running, put `JAVA_RUNNER_URL=http://127.0.0.1:4100` and `JAVA_RUNNER_KEY=dev` in
`.env.local`.
