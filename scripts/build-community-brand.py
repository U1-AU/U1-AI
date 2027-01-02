from pathlib import Path
import math,re
from PIL import Image,ImageDraw,ImageFont
from xml.sax.saxutils import escape
root=Path('.')
out=root/'docs/branding'
mark=re.search(r'<path d="([^"]+)"', (root/'public/u1-monochrome.svg').read_text()).group(1)
points=[tuple(map(float,p)) for p in re.findall(r'[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)',mark)]
navy='#081424'; silver='#DBE5F2'; cyan='#4FE0FF'
def svg(w,h,brand,sub,line,avatar=False):
    size=156 if not avatar else 310
    s=size/64
    tx=70 if not avatar else (w-size)/2
    ty=(h-size)/2
    words='' if avatar else f'<text x="260" y="126" fill="{silver}" font-family="Arial, sans-serif" font-size="68" font-weight="700" letter-spacing="1">{escape(brand)}</text><text x="264" y="168" fill="{cyan}" font-family="Arial, sans-serif" font-size="20" font-weight="600" letter-spacing="4">{escape(sub)}</text><text x="264" y="207" fill="#B9CADC" font-family="Arial, sans-serif" font-size="18">{escape(line)}</text>'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-label="{escape(brand)}"><defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#06101F"/><stop offset="1" stop-color="#132B42"/></linearGradient><linearGradient id="mark" x2="1" y2="1"><stop stop-color="{silver}"/><stop offset=".48" stop-color="#A9C3DA"/><stop offset="1" stop-color="{cyan}"/></linearGradient><pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="#9BDFFF" opacity=".055"/></pattern><linearGradient id="sweep"><stop stop-color="#4FE0FF" stop-opacity="0"/><stop offset=".5" stop-color="#4FE0FF" stop-opacity=".8"/><stop offset="1" stop-color="#4FE0FF" stop-opacity="0"/></linearGradient></defs><style>@keyframes drift{{0%{{transform:translateX(-400px)}}100%{{transform:translateX({w}px)}}}}.scan{{animation:drift 7s linear infinite}}@media(prefers-reduced-motion:reduce){{.scan{{animation:none;display:none}}}}</style><rect width="{w}" height="{h}" fill="url(#bg)"/><rect width="{w}" height="{h}" fill="url(#grid)"/><rect x="17" y="17" width="{w-34}" height="{h-34}" rx="18" fill="none" stroke="#6AC8EE" opacity=".25"/><path d="M24 {h-28}H{w-24}" stroke="#4FE0FF" opacity=".20"/><rect class="scan" x="0" y="{h-30}" width="250" height="3" fill="url(#sweep)"/><path d="{mark}" fill="url(#mark)" transform="translate({tx} {ty}) scale({s})"/>{words}</svg>'''
(out/'u1-ai-banner.svg').write_text(svg(1200,320,'U1 AI','BUILT FOR WHAT’S NEXT','Your local-first assistant · chat · code · agents · models'))
(out/'u1-au-avatar.svg').write_text(svg(512,512,'U1-AU','BUSINESS & IT','',True))
# Draw a motion design from the existing vector mark; no third-party imagery.
def render(w,h,title,subtitle,detail,avatar=False,frames=24):
    bold='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'; reg='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
    static=Image.new('RGB',(w,h)); d=ImageDraw.Draw(static)
    for y in range(h):
        t=y/max(h-1,1); c=tuple(round(a+(b-a)*t) for a,b in zip((6,16,31),(19,43,66))); d.line((0,y,w,y),fill=c)
    grid=max(24,w//25)
    for x in range(0,w,grid): d.line((x,0,x,h),fill=(18,36,54))
    for y in range(0,h,grid): d.line((0,y,w,y),fill=(18,36,54))
    margin=max(9,w//65); d.rounded_rectangle((margin,margin,w-margin-1,h-margin-1),radius=13,outline=(46,83,105),width=1)
    size=int(h*.63 if avatar else h*.60); x=(w-size)//2 if avatar else int(w*.06); y=(h-size)//2
    mask=Image.new('L',(w,h)); md=ImageDraw.Draw(mask); md.polygon([(x+a*size/64,y+b*size/64) for a,b in points],fill=255)
    markimg=Image.new('RGB',(w,h)); m=ImageDraw.Draw(markimg)
    for yy in range(h):
        t=max(0,min(1,(yy-y)/max(size,1))); c=tuple(round(a+(b-a)*t) for a,b in zip((219,229,242),(79,224,255))); m.line((0,yy,w,yy),fill=c)
    static.paste(markimg,(0,0),mask)
    d=ImageDraw.Draw(static)
    if not avatar:
        tx=x+size+int(w*.04); yy=int(h*.24)
        d.text((tx,yy),title,font=ImageFont.truetype(bold,int(h*.205)),fill=(219,229,242))
        d.text((tx,int(h*.50)),subtitle,font=ImageFont.truetype(bold,max(12,int(h*.068))),fill=(79,224,255))
        font_size=max(10,int(h*.062))
        while font_size>10 and d.textlength(detail,font=ImageFont.truetype(reg,font_size))>w-tx-margin*3: font_size-=1
        d.text((tx,int(h*.66)),detail,font=ImageFont.truetype(reg,font_size),fill=(185,202,220))
    base=static.copy(); arr=[]
    # slow sweep confined to 2px bottom edge; no flashing.
    for i in range(frames):
        a=base.copy(); d=ImageDraw.Draw(a); edge=h-margin-8; pos=-int(w*.2)+int((w*1.4)*i/frames); band=max(12,w//6)
        for xx in range(max(margin,pos),min(w-margin,pos+band)):
            t=(xx-pos)/band; strength=math.sin(math.pi*t)**2; col=tuple(round(a+(b-a)*strength) for a,b in zip((24,44,60),(79,224,255))); d.line((xx,edge,xx,edge+1),fill=col)
        arr.append(a.quantize(colors=96))
    return base,arr
for name,w,h,title,subtitle,detail,avatar in [
 ('u1-ai-banner',900,240,'U1 AI','BUILT FOR WHAT’S NEXT','Local-first assistant · chat · code · agents',False),
 ('u1-au-discord-banner',960,540,'U1-AU','BUSINESS & IT','Australian software · AI · automation',False),
 ('u1-au-avatar',512,512,'U1-AU','','',True)]:
    base,arr=render(w,h,title,subtitle,detail,avatar)
    base.save(out/(name+'.png'),optimize=True)
    arr[0].save(out/(name+'.gif'),save_all=True,append_images=arr[1:],duration=120,loop=0,optimize=True,disposal=1)
