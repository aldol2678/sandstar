"""Verify reviewed A-spot assets, serving only image bytes as static assets."""
from pathlib import Path
import hashlib
import sys

src, out = map(Path, sys.argv[1:])
expected = set("angler-atlas far-background front-bank underwater-gradient surface-tile bottom-tile river_fish perch carp prop-reeds prop-stones bobber-32".split())
expected = {x+".webp" for x in expected} | {"angler-atlas.json"}
data = {}
for line in (src / "SHA256SUMS.txt").read_text().splitlines():
    sha, name = line.split()
    if name not in expected or name in data:
        raise ValueError(f"unexpected A-spot art: {name}")
    data[name] = (src / name).read_bytes()
    if hashlib.sha256(data[name]).hexdigest() != sha:
        raise ValueError(f"unexpected A-spot hash: {name}")
if set(data) != expected:
    raise ValueError("incomplete A-spot art")
dest = out / "fishing-s1/a-v03"
dest.mkdir(parents=True, exist_ok=True)
with (out / "_headers").open("a", encoding="utf8") as f:
    for name, b in sorted(data.items()):
        if not name.endswith(".webp"):
            continue
        (dest / name).write_bytes(b)
        f.write(f"\n/fishing-s1/a-v03/{name}\n  Content-Type: image/webp\n  Cache-Control: public, max-age=31536000, immutable\n  X-Content-Type-Options: nosniff\n")
print("A-spot static art:", sum(len(v) for k,v in data.items() if k.endswith(".webp")), "bytes")

variants = src.parent / 'fishing-bc'
variant_names = {'b-dock-foreground.webp', 'b-deep-shelf.webp', 'c-rock-foreground.webp',
                 'c-shallow-gravel.webp', 'c-current-foam.webp'}
variant_dest = out / 'fishing-s1/bc-v01'
variant_dest.mkdir(parents=True, exist_ok=True)
verified = set()
with (out / '_headers').open('a', encoding='utf8') as f:
    for line in (variants / 'SHA256SUMS.txt').read_text().splitlines():
        sha, name = line.split()
        if name not in variant_names or name in verified:
            raise ValueError(f'unexpected B/C art: {name}')
        b = (variants / name).read_bytes()
        if hashlib.sha256(b).hexdigest() != sha:
            raise ValueError(f'unexpected B/C hash: {name}')
        verified.add(name)
        (variant_dest / name).write_bytes(b)
        f.write(f'\n/fishing-s1/bc-v01/{name}\n  Content-Type: image/webp\n  Cache-Control: public, max-age=31536000, immutable\n  X-Content-Type-Options: nosniff\n')
if verified != variant_names:
    raise ValueError('incomplete B/C art')


# Existing SFX routing, new local loops only. No runtime requests to generation services.
ambience=src.parent / 'fishing-ambience'
if ambience.is_dir():
    audio_dest = out / 'fishing-s1/ambience-v01'
    audio_dest.mkdir(parents=True,exist_ok=True)
    done=set()
    with (out/'_headers').open('a',encoding='utf8') as f:
        for line in (ambience/'SHA256SUMS.txt').read_text().splitlines():
            sha,name=line.split()
            if name not in {'b.mp3','c.mp3'} or name in done:raise ValueError(f'unexpected fishing loop {name}')
            b=(ambience/name).read_bytes()
            if hashlib.sha256(b).hexdigest()!=sha:raise ValueError(f'unexpected fishing loop hash: {name}')
            (audio_dest/name).write_bytes(b)
            f.write(f'\n/fishing-s1/ambience-v01/{name}\n  Content-Type: audio/mpeg\n  Cache-Control: public, max-age=31536000, immutable\n  X-Content-Type-Options: nosniff\n')
            done.add(name)
    if done!={'b.mp3','c.mp3'}:raise ValueError('incomplete fishing ambience')
