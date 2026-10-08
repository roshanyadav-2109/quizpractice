"""Copies every image the database references from Cloudinary into the R2 bucket, byte for byte.
Key = <cloud>/v<version>/<public_id>.<format>   (the same path Cloudinary serves it from).
Safe to re-run: a file already in R2 with a matching hash is skipped. Never deletes or overwrites anything different
(a mismatch is reported and left alone). Reads the Cloudinary side only (plain GETs of public image addresses)."""
import json, hashlib, os, sys, time, threading, urllib.request, urllib.error, concurrent.futures as cf
import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

LIMIT = int(sys.argv[1]) if len(sys.argv) > 1 else None
env = dict(l.strip().split('=', 1) for l in open('.r2-credentials'))
s3 = boto3.client('s3', endpoint_url=f"https://{open('account.id').read().strip()}.r2.cloudflarestorage.com",
                  aws_access_key_id=env['R2_ACCESS_KEY_ID'], aws_secret_access_key=env['R2_SECRET_ACCESS_KEY'], region_name='auto',
                  config=Config(retries={'max_attempts': 5, 'mode': 'standard'}, max_pool_connections=32))
BUCKET = 'quizspace-images'
MAGIC = {'png': b'\x89PNG\r\n\x1a\n', 'jpg': b'\xff\xd8\xff', 'jpeg': b'\xff\xd8\xff', 'gif': b'GIF8', 'webp': b'RIFF'}
TYPES = {'png': 'image/png', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'gif': 'image/gif', 'webp': 'image/webp'}
refs = json.load(open('refs.json'))
if LIMIT: refs = refs[:LIMIT]
lock = threading.Lock(); out = open('manifest.jsonl', 'a'); log = open('copy.log', 'a')
stats = {'copied': 0, 'skipped': 0, 'failed': 0}

def say(msg):
    with lock: log.write(msg + '\n'); log.flush()

def one(r):
    cloud, v, pid, fmt = r['cloud'], r['version'], r['public_id'], r['format']
    key = f"{cloud}/v{v}/{pid}.{fmt}"
    src = f"https://res.cloudinary.com/{cloud}/image/upload/v{v}/{pid}.{fmt}"
    for attempt in range(5):
        try:
            req = urllib.request.Request(src, headers={'User-Agent': 'quizspace-r2-migration'})
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = resp.read(); ctype = resp.headers.get('content-type', ''); etag = resp.headers.get('etag', '')
                if resp.status != 200: raise ValueError(f'status {resp.status}')
            if not data: raise ValueError('empty body')
            if not ctype.startswith('image/'): raise ValueError('content-type ' + ctype)
            if not data.startswith(MAGIC[fmt]): raise ValueError('file does not look like ' + fmt)
            if resp.headers.get('content-length') and int(resp.headers['content-length']) != len(data): raise ValueError('truncated')
            sha = hashlib.sha256(data).hexdigest()
            try:
                head = s3.head_object(Bucket=BUCKET, Key=key)
                if head.get('Metadata', {}).get('sha256') == sha and head['ContentLength'] == len(data):
                    with lock: stats['skipped'] += 1
                    return
                raise RuntimeError(f'EXISTS BUT DIFFERENT: {key}')
            except ClientError as e:
                if e.response['Error']['Code'] not in ('404', 'NoSuchKey', 'NotFound'): raise
            s3.put_object(Bucket=BUCKET, Key=key, Body=data, ContentType=TYPES[fmt],
                          CacheControl='public, max-age=31536000, immutable', Metadata={'sha256': sha, 'source': cloud})
            with lock:
                stats['copied'] += 1
                out.write(json.dumps({'key': key, 'bytes': len(data), 'sha256': sha, 'source_etag': etag, 'cloud': cloud}) + '\n'); out.flush()
            return
        except RuntimeError as e:
            say('FAILED ' + str(e)); 
            with lock: stats['failed'] += 1
            return
        except Exception as e:
            if attempt == 4:
                say(f'FAILED {key}: {e}')
                with lock: stats['failed'] += 1
            else: time.sleep(2 ** attempt)

t0 = time.time()
with cf.ThreadPoolExecutor(8) as ex:
    futs = [ex.submit(one, r) for r in refs]
    for i, f in enumerate(cf.as_completed(futs), 1):
        if i % 500 == 0: print(f'{i}/{len(refs)}  {stats}  {int(time.time() - t0)}s', flush=True)
print('FINISHED', stats, f'{int(time.time() - t0)}s', flush=True)
