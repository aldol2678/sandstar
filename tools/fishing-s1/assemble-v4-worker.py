"""Assemble the already tested fishing v4 Worker without changing incumbent Cloudflare assets."""
import base64
import hashlib
import json
import sys
from pathlib import Path

if __name__ == '__main__':
    module, assets, output = map(Path,sys.argv[1:])
    candidate=module.read_text()
    if hashlib.sha256(module.read_bytes()).hexdigest()!='90c3b0059df0d99a691bc5bf4f287938ea1a78b05151513751cbffcd0b74c8ed':
        raise ValueError('not the frozen v4 build')
    data={}
    for folder,ext,kind in [('fishing-s1/ambience-v01','mp3','audio/mpeg'),('fishing-s1/bc-v01','webp','image/webp')]:
        for f in sorted((assets/folder).glob('*.'+ext)):
            data['/'+folder+'/'+f.name]=[kind,base64.b64encode(f.read_bytes()).decode()]
    assert len(data)==7
    anchor='export default {async fetch(req){'
    target='if(p==="/healthz")'
    route='if(Object.hasOwn(FISH_V4_STATIC,p)){const [type,bytes]=FISH_V4_STATIC[p];return new Response(req.method==="HEAD"?null:b64bytes(bytes),{headers:{...h,"cache-control":"public, max-age=31536000, immutable","content-type":type}});}\n'
    assert candidate.count(anchor)==candidate.count(target)==1
    release=candidate.replace(anchor,'const FISH_V4_STATIC='+json.dumps(data,separators=(',',':'))+';\n'+anchor,1).replace(target,route+target,1)
    b=release.encode()
    if hashlib.sha256(b).hexdigest()!='f70d2b31a751613b7ed470a5492939e2794d19380192f6c504c1d97813a5fdc5':
        raise ValueError('release SHA mismatch')
    output.write_bytes(b)
