"""Derive application sizes from the approved transparent Aerospace master and avatar.

Pillow is only needed to regenerate these checked-in artwork derivatives.
Packaging uses the generated PNGs without needing an external image tool.
"""
from pathlib import Path
from PIL import Image
root=Path(__file__).resolve().parents[1]
brand=root/'public/brand'
master=Image.open(brand/'u1-aerospace-master.png').convert('RGBA')
avatar=Image.open(root/'docs/branding/u1-au-avatar.png').convert('RGBA')
for size in (16,32,64,128,256,512,1024):
    # Native install icon: approved transparent square composition.
    if size==512:
        (brand/f'u1-icon-{size}.png').write_bytes((root/'docs/branding/u1-au-avatar.png').read_bytes())
    else:
        avatar.resize((size,size),Image.Resampling.LANCZOS).save(brand/f'u1-icon-{size}.png',optimize=True)
for size in (64,128,256):
    # UI: retain the full transparent approved mark, centered without a dark tile.
    mark=master.copy()
    mark.thumbnail((size,size),Image.Resampling.LANCZOS)
    canvas=Image.new('RGBA',(size,size))
    canvas.alpha_composite(mark,((size-mark.width)//2,(size-mark.height)//2))
    canvas.save(brand/f'u1-mark-{size}.png',optimize=True)
# Android launcher and iOS AppIcon remain native square icons; widget/UI use transparent mark.
(root/'mobile/android/app/src/main/res/drawable-nodpi/u1_mark.png').write_bytes((brand/'u1-mark-128.png').read_bytes())
(root/'mobile/android/app/src/main/res/drawable-nodpi/ic_u1.png').write_bytes((brand/'u1-icon-512.png').read_bytes())
ios=Image.new('RGBA',(1024,1024),'#050917')
ios.alpha_composite(Image.open(brand/'u1-icon-1024.png').convert('RGBA'))
ios.convert('RGB').save(root/'mobile/ios/U1AICompanion/Assets.xcassets/AppIcon.appiconset/u1-icon-1024.png',optimize=True)
for target in ('U1AICompanion','U1QuickLaunchWidget'):
    (root/f'mobile/ios/{target}/Assets.xcassets/U1Mark.imageset/u1-icon-128.png').write_bytes((brand/'u1-mark-128.png').read_bytes())

# One finite, small, transparent welcome animation, derived from the exact 30fps source.
animated=Image.open(brand/'u1-aerospace-master.webp')
frames=[]
durations=[]
for i in range(animated.n_frames):
    animated.seek(i)
    frame=animated.convert('RGBA');frame.thumbnail((128,128),Image.Resampling.LANCZOS)
    canvas=Image.new('RGBA',(128,128));canvas.alpha_composite(frame,((128-frame.width)//2,(128-frame.height)//2))
    frames.append(canvas);durations.append(animated.info.get('duration',33))
frames[0].save(brand/'u1-welcome-motion.webp',save_all=True,append_images=frames[1:],duration=durations,loop=1,lossless=False,quality=88,method=4)
