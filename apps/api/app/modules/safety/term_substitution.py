"""답변 용어 치환 — 관리자가 정한 고정 규칙(아멘→아주 등)을 답변에 결정론으로 적용한다.

- 긴 표현부터 한 번만 바꾼다(바꾼 결과를 다시 바꾸지 않는다).
- 바뀐 낱말 뒤 조사를 받침에 맞춘다: 아멘은 → 아주는.
- 스트리밍은 `feed`/`flush` 로 조각 경계에 걸친 낱말·조사를 붙잡아 두었다가 내보낸다.
"""

import re
from typing import NamedTuple


class TermRule(NamedTuple):
    source: str
    target: str


# (받침 있을 때, 받침 없을 때). 긴 후보를 먼저 본다 — "이여" 가 "이" 보다 앞서야 한다.
_JOSA_PAIRS: tuple[tuple[str, str], ...] = (
    ("이여", "여"),
    ("으로", "로"),
    ("은", "는"),
    ("이", "가"),
    ("을", "를"),
    ("과", "와"),
    ("아", "야"),
)
# 낱말 뒤로 살펴야 하는 글자 수: 조사 최대 2자 + 한 글자 조사 뒤 확인 1자
_LOOKAHEAD = 3


def _is_syllable(ch: str) -> bool:
    return "가" <= ch <= "힣"


def _final(ch: str) -> int:
    """받침 번호(0=없음, 8=ㄹ)."""
    return (ord(ch) - 0xAC00) % 28


def _has_batchim(ch: str, pair: tuple[str, str]) -> bool:
    final = _final(ch)
    # ㄹ 받침은 "으로" 가 아니라 "로" 를 쓴다(말로, 하늘로)
    if pair[0] == "으로":
        return final not in (0, 8)
    return final != 0


def _fix_josa(source: str, target: str, text: str, at: int) -> tuple[int, str]:
    """text[at:] 의 조사를 target 받침에 맞춘다. (바꿀 길이, 새 조사)를 돌려준다."""
    src_last, tgt_last = source[-1], target[-1]
    if not (_is_syllable(src_last) and _is_syllable(tgt_last)):
        return 0, ""
    for pair in _JOSA_PAIRS:
        current = pair[0] if _has_batchim(src_last, pair) else pair[1]
        if not text.startswith(current, at):
            continue
        # 한 글자 조사 뒤에 한글이 이어지면 조사가 아니다(아멘이다, 아멘이라고)
        if len(current) == 1 and pair[0] != "으로":
            nxt = at + 1
            if nxt < len(text) and _is_syllable(text[nxt]):
                return 0, ""
        return len(current), pair[0] if _has_batchim(tgt_last, pair) else pair[1]
    return 0, ""


class TermSubstituter:
    """규칙 묶음 하나. 요청마다 새로 만든다(스트리밍 버퍼를 가진다)."""

    def __init__(self, rules: list[TermRule]) -> None:
        rules = [r for r in rules if r.source]
        self._targets = {r.source: r.target for r in rules}
        ordered = sorted(self._targets, key=len, reverse=True)
        self._pattern = re.compile("|".join(re.escape(s) for s in ordered)) if ordered else None
        self._hold = (len(ordered[0]) if ordered else 0) + _LOOKAHEAD
        self._buffer = ""

    def apply(self, text: str) -> str:
        return self._render(text, len(text))

    def feed(self, text: str) -> str:
        """조각을 받아 확정된 앞부분만 바꿔 돌려준다."""
        if self._pattern is None:
            return text
        self._buffer += text
        buf = self._buffer
        cut = len(buf) - self._hold
        if cut <= 0:
            return ""
        # 자르는 자리가 낱말이나 그 뒤 조사 확인 범위에 걸치면 낱말 앞으로 물린다
        matches = [m for m in self._pattern.finditer(buf) if m.start() < cut]
        for m in reversed(matches):
            if m.end() + _LOOKAHEAD > cut:
                cut = m.start()
        if cut <= 0:
            return ""
        self._buffer = buf[cut:]
        return self._render(buf, cut)

    def flush(self) -> str:
        rest, self._buffer = self._buffer, ""
        return self._render(rest, len(rest))

    def _render(self, text: str, limit: int) -> str:
        if self._pattern is None:
            return text[:limit]
        out: list[str] = []
        pos = 0
        for m in self._pattern.finditer(text):
            if m.start() >= limit:
                break
            if m.start() < pos:  # 앞 낱말의 조사로 이미 먹은 자리
                continue
            source = m.group()
            target = self._targets[source]
            josa_len, josa = _fix_josa(source, target, text, m.end())
            out.append(text[pos : m.start()])
            out.append(target + josa)
            pos = m.end() + josa_len
        out.append(text[pos:limit])
        return "".join(out)


def apply_term_rules(text: str, rules: list[TermRule]) -> str:
    return TermSubstituter(rules).apply(text) if rules else text
