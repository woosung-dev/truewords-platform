"""index.html(세로 캔버스)의 프레임을 읽어 board.html 의 SECS 데이터를 다시 채운다.
사용: python3 build_board.py  (a/ 폴더에서). 그림 크기를 읽으려면 Pillow 필요."""
import re, json
from PIL import Image
s = open('index.html', encoding='utf-8').read()
txt = lambda h: re.sub(r'\s+', ' ', re.sub('<[^>]+>', ' ', h)).strip()
NAMES = [('말씀 서고','서고'),('말씀 검색','검색'),('AI 요약 · 실제','AI 요약 · 실제 화면'),('AI 요약 · 제안','AI 요약 · 제안 시안'),('AI 요약','AI 요약'),('요약 보기','AI 요약'),('읽기 설정','읽기 설정'),
         ('말씀 읽기 · 모바일','읽기 · 모바일'),('말씀 읽기 · PC','읽기 · PC'),('읽기 중 AI','읽기 중 AI 요약·묵상 (3안 비교)'),('보내기','보내기')]
secs = []
for p in re.split(r'<h2 class="group-title">', s)[1:]:
    head = p.split('</h2>')[0]; g = txt(head)
    title = next((v for k, v in NAMES if g.startswith(k)), g[:20])
    note = re.sub(r'^\(|\)$', '', txt(head[head.index('<span'):])) if '<span' in head else ''
    frames = []
    for cls, body in re.findall(r'<figure class="([^"]*)">(.*?)</figure>', p, re.S):
        cap = re.search(r'<figcaption[^>]*>(.*?)</figcaption>', body, re.S).group(1)
        n = txt(re.search(r'<span class="n">(.*?)</span>', cap).group(1)); t = txt(cap)[len(n):].strip()
        m = re.search(r'<p class="memo">(.*?)</p>', body, re.S); memo = txt(m.group(1)).replace('바꾼 점 ', '', 1) if m else ''
        imgs = re.findall(r'<img src="([^"]+)"', body)
        for i, im in enumerate(imgs):
            w, h = Image.open(im).size; pc = w > 1000
            dw = 1280 if pc else 390
            st = '실제 화면' if ('실제 화면' in t or title.endswith('실제 화면')) else '채택' if n.startswith('P3') else '오픈 후 검토' if n.startswith('P2') else '참고' if n.startswith('P1') else ('검토 필요' if '검토 필요' in t else '')
            frames.append(dict(id=f'{n}-{i+1}' if len(imgs) > 1 else n, n=f'{n}-{i+1}' if len(imgs) > 1 else n, t=t, memo=memo, src=im,
                               w=dw, h=round(h*dw/w), pc=pc, st=st, row=(n[:2] if n.startswith('P') else '')))
    if frames: secs.append(dict(title=title, note=note, frames=frames))
b = open('board.html', encoding='utf-8').read()
b = re.sub(r'const SECS=.*?;\nconst KEY', lambda _: 'const SECS=' + json.dumps(secs, ensure_ascii=False) + ';\nconst KEY', b, count=1, flags=re.S)
open('board.html', 'w', encoding='utf-8').write(b)
print(sum(len(x['frames']) for x in secs), 'frames in', len(secs), 'sections')
