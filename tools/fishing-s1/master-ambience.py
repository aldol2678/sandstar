"""Master two ElevenLabs loops offline. Input: raw B then raw C from the user's Flow."""
import subprocess,sys
from pathlib import Path
import numpy as np
RATE=32000
DEST=Path(__file__).resolve().parents[2]/'assets/fishing-ambience'
for spot,src in zip(('b','c'),sys.argv[1:],strict=True):
    raw=subprocess.check_output(['ffmpeg','-v','error','-i',src,'-af','highpass=f=65','-ac','1','-ar',str(RATE),'-f','f32le','-'])
    pcm=np.frombuffer(raw,dtype='<f4').copy()
    assert RATE*11.8 < len(pcm) < RATE*12.2
    k=round(RATE*.18)
    theta=np.linspace(0,np.pi/2,k,dtype=np.float32)
    pcm=np.concatenate([pcm[k:-k],pcm[-k:]*np.cos(theta)+pcm[:k]*np.sin(theta)])
    pcm-=pcm.mean()
    def fit(pcm,target=.043,cap=.33):
        # Soft limiting keeps quiet dock texture audible without amplifying isolated creaks.
        def at(m):return cap*np.tanh(pcm*m/cap)
        lo,hi=0,500
        for _ in range(28):
            mid=(lo+hi)/2
            if np.sqrt(np.mean(at(mid)**2))<target:lo=mid
            else:hi=mid
        return at(hi)
    pcm=fit(pcm)
    assert abs(float(pcm[0]-pcm[-1]))<.06
    proc=subprocess.run(['ffmpeg','-y','-v','error','-f','f32le','-ar',str(RATE),'-ac','1','-i','-','-c:a','libmp3lame','-b:a','64k',str(DEST/f'{spot}.mp3')],input=pcm.astype('<f4').tobytes(),check=True)
    print(spot,'samples',len(pcm),'length',round(len(pcm)/RATE,3),'rms',round(20*np.log10(np.sqrt(np.mean(pcm**2))),2),'peak',round(20*np.log10(np.max(np.abs(pcm))),2))
