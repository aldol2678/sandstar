"""Deterministic original B/C overlays, exported as lossless alpha WebP."""
from pathlib import Path
import random, hashlib
from PIL import Image, ImageDraw

root=Path(__file__).resolve().parents[2]/'assets/fishing-bc'
root.mkdir(exist_ok=True)
rng=random.Random(319201)
def canvas(w,h):
    im=Image.new('RGBA',(w,h)); return im,ImageDraw.Draw(im)
def save(im,name):
    im.save(root/(name+'.webp'),lossless=True,method=6)
def poly(d,pts,c):d.polygon(pts,fill=c)
def dots(d,bounds,palette,k=90):
    x,y,a,b=bounds
    for _ in range(k):
        u,v=rng.randrange(x,a),rng.randrange(y,b)
        d.line((u,v,u+rng.randint(1,4),v),fill=rng.choice(palette))
# Deck top ends at y=48 (the foot datum). Posts extend beneath the surface.
im,d=canvas(288,192)
for x in (25,101,181,245):
    y=150+rng.randrange(25)
    poly(d,[(x,46),(x+14,46),(x+14,y),(x+8,y+6),(x,y+3)],'#3b463d')
    d.rectangle((x+2,48,x+5,y),fill='#68725a')
    d.line((x+11,63,x+11,y),fill='#263b36')
poly(d,[(0,21),(252,21),(279,29),(269,48),(0,48)],'#a78153')
poly(d,[(0,48),(269,48),(265,58),(0,58)],'#5c4f39')
for x in range(4,253,24):
    d.line((x,22,x+4,46),fill='#705337',width=2)
    d.line((x+1,23,x+6,46),fill='#d5af77')
dots(d,(0,29,253,46),['#af8958','#8a6846','#c19a66','#9b744d'],220)
d.line((0,48,268,48),fill='#d5ae72',width=2)
save(im,'b-dock-foreground')
# Dark shelf with staggered ridges. Upper contour is the actual floor.
im,d=canvas(780,160)
a=[(0,34),(79,24),(160,39),(262,28),(367,42),(458,34),(548,27),(615,43),(700,32),(780,39)]
poly(d,a+[(780,160),(0,160)],'#274744')
poly(d,[(0,76),(118,62),(217,91),(338,61),(477,84),(607,70),(780,93),(780,160),(0,160)],'#203936')
for x,y,s in [(76,64,28),(170,91,23),(348,80,22),(515,91,39),(659,76,20),(718,132,31),(283,136,14)]:
    poly(d,[(x-s,y+7),(x-s//2,y-s//2),(x+s//2,y-s//3),(x+s,y+5),(x+s//3,y+11)],'#49645a')
    d.line((x-s//2,y-s//2,x+s//2,y-s//3),fill='#607164',width=2)
dots(d,(0,45,775,157),['#345048','#3b544b','#293f37'],430)
save(im,'b-deep-shelf')
# Matte rocky ledge with a broad, clearly walkable top.
im,d=canvas(288,192)
poly(d,[(0,41),(21,30),(56,24),(109,27),(143,20),(194,26),(241,30),(276,38),(286,54),(272,67),(260,97),(230,111),(216,136),(138,146),(110,176),(0,185)],'#52594d')
poly(d,[(0,41),(21,30),(56,24),(109,27),(143,20),(194,26),(241,30),(276,38),(286,54),(214,54),(180,48),(122,54),(60,48),(0,54)],'#a6a28b')
for x,y,s in [(38,66,30),(88,91,34),(149,64,38),(225,80,26),(39,129,28),(130,119,27),(191,111,24)]:
    poly(d,[(x-s,y),(x-10,y-10),(x+s,y-2),(x+s-11,y+17),(x-9,y+23)],rng.choice(['#677163','#777b68','#626c5c','#84816a']))
    d.line((x-9,y-9,x+s-2,y-2),fill='#a2a28b',width=2)
dots(d,(8,35,250,47),['#b6ae91','#908e79','#7f8571'],150)
d.line((0,54,60,48,122,54,180,48,214,54,285,54),fill='#c4baa0',width=2)
save(im,'c-rock-foreground')
im,d=canvas(780,160)
poly(d,[(0,43),(60,34),(147,42),(230,26),(311,34),(400,24),(475,37),(583,23),(670,32),(780,29),(780,160),(0,160)],'#675f4b')
for i in range(180):
    x,y=rng.randrange(6,774),rng.randrange(41,153)
    w,h=rng.randrange(3,13),rng.randrange(2,6)
    d.ellipse((x-w,y-h,x+w,y+h),fill=rng.choice(['#8d8665','#857c60','#9d8b67','#697268','#a19a7a','#776a51']))
    d.line((x-w//2,y-h,x+2,y-h),fill='#aca480')
save(im,'c-shallow-gravel')
im,d=canvas(780,128)
for i in range(37):
    x=rng.randrange(1,777);y=rng.randrange(10,114);w=rng.randrange(13,69)
    c=rng.choice([(201,241,221,85),(231,252,227,135),(163,239,213,65)])
    d.arc((x,y,min(779,x+w),y+10),194,353,fill=c,width=rng.choice([1,2,3]))
    if i%3==0:d.ellipse((x+3,y+5,x+7,y+8),fill=c)
save(im,'c-current-foam')
files=sorted(root.glob('*.webp'))
(root/'SHA256SUMS.txt').write_text(''.join(hashlib.sha256(f.read_bytes()).hexdigest()+'  '+f.name+'\n' for f in files))
print({f.name:f.stat().st_size for f in files})
