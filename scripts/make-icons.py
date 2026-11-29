#!/usr/bin/env python3
"""ينشئ أيقونات التطبيق (PWA) — يعمل على GitHub Actions عبر Pillow."""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'icons')
os.makedirs(OUT, exist_ok=True)


TEAL1=(15,118,110); TEAL2=(20,184,166); WHITE=(255,255,255)

def gradient(size, c1, c2):
    w,h=size
    img=Image.new('RGB',(w,h),c1)
    d=ImageDraw.Draw(img)
    for y in range(h):
        t=y/(h-1)
        col=tuple(int(c1[i]+(c2[i]-c1[i])*t) for i in range(3))
        d.line([(0,y),(w,y)],fill=col)
    return img

def rounded_mask(size, radius):
    m=Image.new('L',size,0)
    ImageDraw.Draw(m).rounded_rectangle([0,0,size[0]-1,size[1]-1],radius=radius,fill=255)
    return m

def icon(size, maskable=False):
    S=512
    base=gradient((S,S),TEAL1,TEAL2)
    if maskable:
        base=gradient((S,S),(10,90,84),TEAL2)
    img=Image.new('RGBA',(S,S),(0,0,0,0))
    if maskable:
        img.paste(base,(0,0))
    else:
        img.paste(base,(0,0),rounded_mask((S,S),110))
    d=ImageDraw.Draw(img)
    k = 0.72 if maskable else 1.0   # keep content inside safe zone for maskable
    def X(x): return int(S/2 + (x-S/2)*k)
    def Y(y): return int(S/2 + (y-S/2)*k)
    # document sheet
    doc=[X(168),Y(96),X(352),Y(366)]
    d.rounded_rectangle(doc,radius=int(22*k),fill=WHITE)
    # folded corner
    fold=[X(352)-int(56*k),Y(96),X(352),Y(96)+int(56*k)]
    d.polygon([(fold[0],fold[1]),(fold[2],fold[1]),(fold[2],fold[3])],fill=(214,235,232))
    # text lines
    line_specs=[(196,160,318),(196,205,318),(196,250,272)]
    for x1,y,x2 in line_specs:
        d.rounded_rectangle([X(x1),Y(y),X(x2),Y(y)+int(16*k)],radius=int(8*k),fill=(15,118,110))
    # camera lens circle bottom-left
    cx,cy,r=X(206),Y(384),int(96*k)
    d.ellipse([cx-r,cy-r,cx+r,cy+r],fill=(255,255,255))
    r2=int(r*0.72)
    d.ellipse([cx-r2,cy-r2,cx+r2,cy+r2],fill=(245,158,11))
    r3=int(r*0.40)
    d.ellipse([cx-r3,cy-r3,cx+r3,cy+r3],fill=(255,255,255))
    r4=int(r*0.22)
    d.ellipse([cx-r4,cy-r4,cx+r4,cy+r4],fill=(15,118,110))
    return img.resize((size,size),Image.LANCZOS)

icon(512).save(os.path.join(OUT, 'icon-512.png'))
icon(192).save(os.path.join(OUT, 'icon-192.png'))
icon(180).save(os.path.join(OUT, 'icon-180.png'))
icon(512,maskable=True).save(os.path.join(OUT, 'icon-maskable-512.png'))
print('icons ok')
