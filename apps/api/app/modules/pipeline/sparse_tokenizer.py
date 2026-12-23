"""한국어 sparse(BM25) 토크나이저. Kiwi 형태소 분석으로 조사·어미를 떼고 내용어만 남긴다.

SPARSE_TOKENIZER=kiwi 일 때만 import 한다(Kiwi 로드 약 1초, 메모리 약 +650MB).
규칙이나 sparse_terms.txt 를 바꾸면 문서 쪽 sparse 벡터를 다시 계산해야 질문 쪽과 맞는다.
"""

import threading
from collections.abc import Iterable
from pathlib import Path
from typing import cast

from kiwipiepy import Kiwi, Token

_KEEP_AS_IS = frozenset({"NNG", "NNP", "NR", "XR", "SL", "SH", "SN"})  # 명사·수사·어근·외국어·한자·숫자
_PREDICATE = frozenset({"VV", "VA"})  # 동사·형용사 → 어간+"다". 불규칙 표시(VV-I, VA-I)도 같은 품사로 본다
_LIGHT = frozenset({"하", "되", "있", "없", "이", "아니", "않", "같"})  # 뜻이 거의 없는 용언은 버린다


def _load_terms() -> dict[str, list[str]]:
    """sparse_terms.txt → {용어: [함께 남길 낱말]}."""
    terms: dict[str, list[str]] = {}
    for line in Path(__file__).with_name("sparse_terms.txt").read_text(encoding="utf-8").splitlines():
        words = line.split("#")[0].split()
        if words:
            terms[words[0]] = words[1:]
    return terms


_TERMS = _load_terms()
# 질문 쪽은 executor 스레드에서 불린다. 생성과 tokenize 를 한 락으로 감싼다.
_lock = threading.Lock()
_kiwi: Kiwi | None = None


def _get_kiwi() -> Kiwi:
    """프로세스당 하나만 만든다. _lock 을 잡은 채로 부른다."""
    global _kiwi
    if _kiwi is None:
        kiwi = Kiwi()
        for term in _TERMS:
            kiwi.add_user_word(term)  # 품사는 기본값 NNP(고유명사)
        _kiwi = kiwi
    return _kiwi


def _select(tokens: list[Token]) -> list[str]:
    out: list[str] = []
    for t in tokens:
        if t.tag in _KEEP_AS_IS:
            out.append(t.form)
        elif t.tag.split("-")[0] in _PREDICATE and t.form not in _LIGHT:
            out.append(t.form + "다")
    for t in tokens:
        out += _TERMS.get(t.form, [])
    return out


def _clean(text: str) -> str:
    # 줄바꿈은 낱말 중간에서도 생기므로 붙인다(공백은 원문에 남아 있다).
    return text.replace("\n", "")


# Kiwi.tokenize 의 반환 타입은 입력(str / list)에 따라 달라지는 Union 으로 선언돼 있어 cast 로 좁힌다.
def tokenize(text: str) -> list[str]:
    with _lock:
        return _select(cast("list[Token]", _get_kiwi().tokenize(_clean(text))))


def tokenize_batch(texts: list[str]) -> list[list[str]]:
    with _lock:
        batches = cast("Iterable[list[Token]]", _get_kiwi().tokenize([_clean(t) for t in texts]))
        return [_select(tokens) for tokens in batches]
