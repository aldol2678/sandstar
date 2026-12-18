"""Restore only known fishing v4 input files from the team release ZIP."""
import hashlib
import sys
import zipfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
EXPECTED={'fishing-bc/c-opposing-bank.glb': '2fc9af211135ef84d4f62b0d8f064b075517cc1a0152385a659eb9d94e84aa53', 'fishing-bc/shore-bank.glb': 'bf39cd31a796546fc4ce6d200e07702fff44a44535a3adabdf2eb62441ade6f8', 'fishing-bc/pier-trestle.glb': '379fe9a8a7869bde55c124d19a8fc92c3de7924bf2a872441fa9482dc02ec317', 'fishing-ambience/b.mp3': '1e99c77623b455a51d565ca8f402f63fc055f493cdb15943a8da3bfb94062248', 'fishing-ambience/c.mp3': 'b1c9eee7b7954ac3ad8d6f4bbc5a8c9c724c4408a7a7fde1b2efe318af494127'}
def restore(path):
    audio=[]
    with zipfile.ZipFile(path) as z:
        verified={}
        for name,sha in EXPECTED.items():
            info=z.getinfo(name)
            if info.file_size>1024*1024:raise ValueError(f"oversize input: {name}")
            data=z.read(info)
            if hashlib.sha256(data).hexdigest()!=sha:raise ValueError(f"wrong release asset: {name}")
            verified[name]=data
    for name,data in verified.items():
        target=ROOT/'assets'/name
        if target.exists() and target.read_bytes()!=data:raise ValueError(f"would replace nonmatching asset: {name}")
    for name,data in verified.items():
        target=ROOT/'assets'/name
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(data)
        if target.parent.name=='fishing-ambience':audio.append(f"{EXPECTED[name]}  {target.name}")
    (ROOT/'assets/fishing-ambience/SHA256SUMS.txt').write_text("\n".join(audio)+"\n")
if __name__=='__main__':restore(sys.argv[1])
