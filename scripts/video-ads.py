# Videoannonser (9:16) av riktiga filmklipp från Mixkit (Free License) med text och logga.
import os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont
VID, OUT, WORK = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True); os.makedirs(WORK, exist_ok=True)
LOGO = '/home/user/tostad/src/assets/brand/logo.png'
F = '/usr/share/fonts/opentype/inter/'
DARK = (6, 42, 25); LIME = (163, 230, 53); WHITE = (255, 255, 255)
W, H, FPS = 1080, 1920, 30
def font(n, s): return ImageFont.truetype(F + n, s)

def wrap(d, text, f, maxw):
    out = []
    for para in text.split('\n'):
        cur = ''
        for w in para.split(' '):
            t = (cur + ' ' + w).strip()
            if d.textlength(t, font=f) <= maxw: cur = t
            else: out.append(cur); cur = w
        out.append(cur)
    return out

def pill(im):
    d = ImageDraw.Draw(im); f = font('Inter-Bold.otf', 34); label = 'TO Städ & Flytt'
    pw = int(d.textlength(label, font=f) + 120); x = (W - pw) // 2; y = 250
    d.rounded_rectangle((x, y, x + pw, y + 72), 36, fill=(255, 255, 255, 235))
    im.alpha_composite(Image.open(LOGO).convert('RGBA').resize((56, 56)), (x + 10, y + 8))
    d.text((x + 76, y + 36), label, font=f, fill=DARK, anchor='lm')

def gradient(im, top, alpha=215):
    g = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(g)
    for y in range(top, H):
        a = int(alpha * min(1, (y - top) / 380)); d.line([(0, y), (W, y)], fill=(6, 42, 25, a))
    im.alpha_composite(g)

def overlay(name, kicker=None, title='', sub=None, bullets=(), cta=False):
    """Text i mitten av bilden (inom Instagrams säkra yta), mörk toning nedifrån."""
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    if cta:
        im.alpha_composite(Image.new('RGBA', (W, H), (6, 42, 25, 175)))
    gradient(im, 700 if not cta else 1200)
    pill(im)
    d = ImageDraw.Draw(im)
    ft = font('InterDisplay-ExtraBold.otf', 112 if cta else 96)
    lines = wrap(d, title, ft, 920)
    lh = int(ft.size * 1.08)
    block = (60 if kicker else 0) + lh * len(lines) + (70 if sub else 0) + 72 * len(bullets)
    y = (1150 - block // 2) if not cta else 760
    x = 80
    if kicker:
        d.text((x, y), kicker.upper(), font=font('Inter-ExtraBold.otf', 46), fill=LIME); y += 72
    for l in lines:
        d.text((x + 3, y + 4), l, font=ft, fill=(0, 0, 0, 120)); d.text((x, y), l, font=ft, fill=WHITE); y += lh
    if sub:
        y += 10; d.text((x, y), sub, font=font('Inter-SemiBold.otf', 46), fill=WHITE); y += 70
    for b in bullets:
        y += 8; d.ellipse((x, y + 16, x + 24, y + 40), fill=LIME)
        d.text((x + 44, y), b, font=font('Inter-SemiBold.otf', 46), fill=WHITE); y += 64
    if cta:
        y += 50
        d.rounded_rectangle((x, y, x + 600, y + 110), 55, fill=LIME)
        d.text((x + 300, y + 55), 'Boka på 2 minuter', font=font('Inter-ExtraBold.otf', 44), fill=DARK, anchor='mm')
        y += 160
        d.text((x, y), 'tostadflytt.se', font=font('InterDisplay-ExtraBold.otf', 70), fill=WHITE); y += 90
        d.text((x, y), '072 222 88 00', font=font('Inter-SemiBold.otf', 50), fill=WHITE)
    p = os.path.join(WORK, name + '.png'); im.save(p); return p

def segment(out, src, ss, dur, cx, png, zoom=1.0):
    """Ett klipp beskuret till 9:16 runt cx (0..1 av bredden), med text ovanpå och mjuk start."""
    w, h = map(int, subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', src]).decode().split(','))
    sh = int(H * zoom); sw = int(round(w * sh / h / 2) * 2)
    if sw < W: sw = int(W * zoom); sh = int(round(h * sw / w / 2) * 2)
    x = max(0, min(sw - W, int(cx * sw - W / 2))); y = (sh - H) // 2
    vf = (f'[0:v]scale={sw}:{sh},crop={W}:{H}:{x}:{y},fps={FPS},setsar=1,eq=saturation=1.08:contrast=1.03[v];'
          f'[1:v]format=rgba,fade=in:st=0:d=0.35:alpha=1[t];[v][t]overlay=0:0,format=yuv420p')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(ss), '-t', str(dur), '-i', src, '-loop', '1', '-t', str(dur), '-i', png,
                    '-filter_complex', vf, '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-r', str(FPS), out], check=True)

def build(name, parts):
    files = []
    for i, (clip, ss, dur, cx, ov) in enumerate(parts):
        png = overlay(f'{name}-{i}', **ov)
        seg = os.path.join(WORK, f'{name}-{i}.mp4'); segment(seg, os.path.join(VID, clip), ss, dur, cx, png); files.append(seg)
    lst = os.path.join(WORK, name + '.txt'); open(lst, 'w').write(''.join(f"file '{f}'\n" for f in files))
    total = sum(p[2] for p in parts)
    out = os.path.join(OUT, name + '.mp4')
    # Tyst ljudspår, så att Instagram tar emot filen och musik kan läggas till i appen.
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-f', 'lavfi', '-t', str(total), '-i', 'anullsrc=r=44100:cl=stereo',
                    '-c:v', 'copy', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', out], check=True)
    # Omslag: första klippets bild med rubriken.
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', '1.2', '-i', files[0], '-frames:v', '1', '-q:v', '2', os.path.join(OUT, name + '-omslag.jpg')], check=True)
    print(out, total)

ADS = {
  'video-01-flyttstadning': [
    ('5319.mp4', 0.5, 3.5, 0.62, dict(kicker='Ska du flytta?', title='Låt oss ta flyttstädningen')),
    ('8727.mp4', 4.5, 3.5, 0.66, dict(title='Kök, badrum, fönster och lister', sub='Allt efter besiktningens checklista')),
    ('5319.mp4', 4.5, 3.5, 0.35, dict(kicker='Flyttstädning', title='45 kr/kvm', sub='efter rutavdrag', bullets=('Fast pris direkt', '14 dagars besiktningsgaranti'))),
    ('5319.mp4', 12.0, 3.5, 0.6, dict(title='Godkänd besiktning. Annars kommer vi tillbaka gratis.', cta=True)),
  ],
  'video-02-flytthjalp': [
    ('31218.mp4', 1.0, 3.5, 0.55, dict(kicker='Flytt på gång?', title='Vi bär. Du slipper.')),
    ('42137.mp4', 0.5, 3.0, 0.5, dict(title='Packhjälp, kartonger och märkning')),
    ('31346.mp4', 3.0, 3.5, 0.6, dict(kicker='Flytthjälp', title='595 kr/h', sub='2 flyttare + lastbil, efter RUT', bullets=('Fast pris i kalkylatorn', 'Försäkrat bohag'))),
    ('31218.mp4', 12.0, 3.5, 0.5, dict(title='Betala först när flytten är klar.', cta=True)),
  ],
  'video-03-hemstadning': [
    ('43392.mp4', 0.5, 3.5, 0.5, dict(kicker='Helgen igen?', title='Lägg den inte på städning')),
    ('43377.mp4', 3.0, 3.5, 0.62, dict(title='Vi dammar, dammsuger och fixar köket')),
    ('8727.mp4', 15.5, 3.5, 0.6, dict(kicker='Hemstädning', title='150 kr/h', sub='efter rutavdrag', bullets=('Samma städare varje gång', 'Avboka gratis 48 h innan'))),
    ('43392.mp4', 5.0, 3.5, 0.5, dict(title='Mer tid för det du gillar.', cta=True)),
  ],
}
for n in (sys.argv[4:] or ADS):
    build(n, ADS[n])
