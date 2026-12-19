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
b = b.replace('<h1>훈독 말씀 · A안<span>보드</span></h1>', '<h1>훈독 말씀 · A안<span>보드 · <a href="final.html" style="color:inherit">구현할 화면만</a></span></h1>')
open('board.html', 'w', encoding='utf-8').write(b)
print(sum(len(x['frames']) for x in secs), 'frames in', len(secs), 'sections')

# ---- 구현할 화면만 모은 보드(final.html) ----
FINAL = [
 ('1 서고', '오늘 훈독 카드 안 "이 대목 요약", 아래 줄은 AI 요약 모아보기 하나', ['02','01','01-b','01-c','02-b-1','02-b-2','02-b-3','02-b-4']),
 ('2 말씀 검색', '', ['S1','S2']),
 ('3 읽기 · 모바일', '구절 메뉴: 색·노트·복사·보내기(·삭제)', ['03','04','04-b-1','04-b-2','04-b-3','04-b-4','07']),
 ('4 읽기 · PC', '', ['09']),
 ('5 읽기 설정', '페이지 넘김(검토 필요)은 뺌', ['06','06-b','06-c','06-d','06-f']),
 ('6 장 끝 묵상 카드', '읽기 끝 "오늘 말씀 읽었습니다" 뒤', ['08','08-b','08-c','08-d']),
 ('7 AI 요약 (묵상 카드 방식)', '맛보기 시트 → "요약 전체 보기" → 카드. 모아보기 목록은 실서버 그대로라 이 보드에서 뺌', ['Y1','Y2','Z1','Z2','Z3','Z4','Z5','Z6','Z7','Z8']),
 ('8 보내기', '구절 메뉴 "보내기"로만 열림', ['10']),
]
allf = {f['id']: f for x in secs for f in x['frames']}
fsecs = [dict(title=t, note=n, frames=[dict(allf[i], st='') for i in ids]) for t, n, ids in FINAL]
fb = re.sub(r'const SECS=.*?;\nconst KEY', lambda _: 'const SECS=' + json.dumps(fsecs, ensure_ascii=False) + ';\nconst KEY', b, count=1, flags=re.S)
fb = fb.replace("const KEY='hoondokBoardA.comments.v1'", "const KEY='hoondokBoardA.final.v1'")
fb = fb.replace('<title>훈독 말씀 A안 · 보드</title>', '<title>훈독 말씀 A안 · 구현할 화면</title>')
fb = fb.replace('<h1>훈독 말씀 · A안<span>보드 · <a href="final.html" style="color:inherit">구현할 화면만</a></span></h1>', '<h1>훈독 말씀 · A안<span>구현할 화면만 · <a href="board.html" style="color:inherit">전체 보드</a></span></h1>')
open('final.html', 'w', encoding='utf-8').write(fb)
print('final:', sum(len(x['frames']) for x in fsecs), 'frames in', len(fsecs), 'sections')
