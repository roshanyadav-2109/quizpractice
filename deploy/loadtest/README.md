# Load test: the exam rush

How many students can start a mock test in the same minute, and finish it together, on the live site. Results and what they
led to: `docs/capacity.md`.

It runs against the live site and database with test students only, and leaves nothing behind. The test students are
`loadtest-<n>@quizspacee.com`. They are trusted by the scraper rules (`risk_trusted`), so no rule flags them, and their
group-signup rows are deleted at once. While they are made and signed in (under a minute for 300), the users-sheet hook row is
taken out and then put back byte for byte, so no test row reaches the sheet. A real sign-up in that minute reaches the sheet
at the nightly rebuild instead. `cleanup.sh` deletes them and everything they made, then proves no row is left.

The traffic goes from the laptop through SSH tunnels to Hostinger's Caddy on `127.0.0.1:443`. Caddy shares it among all four
site copies, Oracle's first, as it does for visitors. Cloudflare is not in the way: its cache would serve some public pages,
so this is the harder case. fail2ban ignores `127.0.0.0/8`, the origin lock lets it in, and the site sees `X-Real-IP 127.0.0.1`.

## Steps

```bash
# 1. Oracle: the scripts, then 300 test students (sheet hook off only meanwhile)
tar -C deploy/loadtest -c setup.sh sessions.mjs cleanup.sh monitor.sh | ssh -i ~/.ssh/quizspace_oracle ubuntu@130.210.45.46 \
  'sudo bash -c "umask 077; mkdir -p /root/lt && tar -C /root/lt -x && chmod 700 /root/lt/*.sh"'
ssh -i ~/.ssh/quizspace_oracle ubuntu@130.210.45.46 'sudo /root/lt/setup.sh 300'

# 2. Laptop: their cookies and papers into a private folder, four tunnels
mkdir -m 700 -p /tmp/qs-loadtest
for f in cookies.json sets.json; do ssh -i ~/.ssh/quizspace_oracle ubuntu@130.210.45.46 "sudo cat /root/lt/$f" > /tmp/qs-loadtest/$f; done
for p in 18443 18444 18445 18446; do ssh -i ~/.ssh/quizspace_vps -f -N -L $p:127.0.0.1:443 root@62.72.29.5; done

# 3. CPU of both machines every 10 s for 30 min (into /root/lt/monitor.log): start each from a file, never from a command line
#    that contains its name (pkill -f would match the starting shell itself)
ssh ... 'sudo bash -c "setsid nohup /root/lt/monitor.sh > /dev/null 2>&1 < /dev/null &"'

# 4. The rush: rounds of 300, 600, 1000... students; each round stops the test if over 5% fail or the slowest 5% pass 15 s
QS_LOADTEST_DIR=/tmp/qs-loadtest node deploy/loadtest/exam.mjs 300,600,1000,1500 60 90 60

# 5. Everything removed
ssh -i ~/.ssh/quizspace_oracle ubuntu@130.210.45.46 'sudo /root/lt/cleanup.sh; sudo rm -rf /root/lt'
pkill -f 'L 1844[3-6]:127.0.0.1:443'; rm -rf /tmp/qs-loadtest
```

The sessions last an hour (GoTrue's JWT expiry): run the rounds within it, or make the students again after `cleanup.sh`.

## Things that bit

- A page request needs `?_rsc=<value>` as Next.js computes it from the request's router headers
  (`computeCacheBustingSearchParam`). Any other value gets a 307. `exam.mjs` sends the router tree of the page the student
  comes from, as a browser does.
- GoTrue limits sign-ins per `CF-Connecting-IP`, so each test student gets its own address from the test range
  `198.18.0.0/15` while being signed in.
- Students opening papers count towards the paper caps (30 an hour, pace after 15 a day). Each test student keeps to the same
  few papers, and reopening a paper the same day is not counted.
