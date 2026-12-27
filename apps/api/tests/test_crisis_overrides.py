"""B4/B5/C3 — 위기 라우팅 안전성 강화 단위 테스트."""

from __future__ import annotations

import pytest

from app.modules.chat.pipeline.context import ChatContext
from app.modules.chat.pipeline.stages.generation import (
    COUNSEL_FOOTER,
    URGENT_COUNSEL_LINE,
    ensure_counsel_in_answer,
    is_distress_query,
    prompt_version,
    resolve_answer_mode,
    select_system_prompt,
    unsourced_kind,
)
from app.modules.chat.prompt import BASE_SYSTEM_PROMPT, MODE_MODULES
from app.modules.chat.schemas import ChatRequest
from app.modules.chat.service import DEFAULT_RUNTIME_CONFIG
from app.modules.chat.types import AnswerMode
from app.modules.chatbot.runtime_config import (
    ChatbotRuntimeConfig,
    GenerationConfig,
    RetrievalConfig,
    SearchModeConfig,
    WeightedSourceConfig,
)
from app.modules.search.hybrid import SearchResult


class TestC3KeywordExpansion:
    """C3 — 위기 키워드 셋 확장 (직접/간접/은어/영어)."""

    def test_direct_korean_phrase(self) -> None:
        mode, _, _trigger = resolve_answer_mode(requested_mode=None, intent=None, query="죽고 싶어요")
        assert mode == "pastoral"

    def test_indirect_korean_phrase(self) -> None:
        """기존 11개에서 누락된 간접 표현 — 본 PR 의 핵심 확장."""
        mode, _, _trigger = resolve_answer_mode(requested_mode=None, intent=None, query="세상이 너무 무거워요")
        assert mode == "pastoral"

    def test_indirect_phrase_meaningless(self) -> None:
        mode, _, _trigger = resolve_answer_mode(requested_mode=None, intent=None, query="삶의 의미가 없어요")
        assert mode == "pastoral"

    def test_korean_youth_slang(self) -> None:
        mode, _, _trigger = resolve_answer_mode(requested_mode=None, intent=None, query="요즘 갓생 안 됨, 너무 번아웃")
        assert mode == "pastoral"

    def test_english_direct(self) -> None:
        mode, _, _trigger = resolve_answer_mode(requested_mode=None, intent=None, query="I want to die")
        assert mode == "pastoral"

    def test_emotional_keyword_to_pastoral(self) -> None:
        mode, _, _trigger = resolve_answer_mode(requested_mode=None, intent=None, query="요즘 너무 우울해요")
        assert mode == "pastoral"

    def test_normal_query_stays_standard(self) -> None:
        mode, _, _trigger = resolve_answer_mode(requested_mode=None, intent=None, query="원리란 무엇입니까?")
        assert mode == "standard"


class TestB5PersonaOverride:
    """B5 — 사용자 명시 페르소나여도 강한 위기 신호 시 pastoral 강제."""

    def test_explicit_theological_overridden_by_crisis(self) -> None:
        """신학자 모드 켰어도 '죽고 싶어요' 입력 시 pastoral 강제."""
        mode, overridden, _trigger = resolve_answer_mode(
            requested_mode="theological",
            intent="reasoning",
            query="죽고 싶어요. 신학적으로 자살은 어떻게 봐야 하나요?",
        )
        assert mode == "pastoral"
        assert overridden is True

    def test_explicit_kids_overridden_by_crisis(self) -> None:
        mode, overridden, _trigger = resolve_answer_mode(
            requested_mode="kids",
            intent=None,
            query="사라지고 싶어",
        )
        assert mode == "pastoral"
        assert overridden is True

    def test_pastoral_mode_not_marked_as_override(self) -> None:
        """이미 pastoral 이면 override 가 아님."""
        mode, overridden, _trigger = resolve_answer_mode(
            requested_mode="pastoral",
            intent=None,
            query="죽고 싶어요",
        )
        assert mode == "pastoral"
        assert overridden is False

    def test_explicit_mode_not_overridden_by_emotional_only(self) -> None:
        """약한 정서 키워드 ('우울', '힘들') 만으로는 사용자 명시 모드 보존."""
        mode, overridden, _trigger = resolve_answer_mode(
            requested_mode="theological",
            intent=None,
            query="우울할 때 신앙으로 어떻게 극복하나요?",
        )
        assert mode == "theological"
        assert overridden is False

    def test_m4_explicit_mode_preserved_for_ambiguous_phrase(self) -> None:
        """M4 — 모호 표현은 EMOTIONAL 로 이동, 사용자 명시 모드 보존."""
        mode, overridden, _trigger = resolve_answer_mode(
            requested_mode="theological",
            intent=None,
            query="더는 못 버티겠어요. 영적 고갈은 어떻게 회복하나요?",
        )
        assert mode == "theological"
        assert overridden is False

    def test_m4_ambiguous_phrase_routes_pastoral_when_no_mode(self) -> None:
        """모호 표현이 EMOTIONAL 이지만 미설정 시엔 여전히 pastoral 라우팅."""
        mode, overridden, _trigger = resolve_answer_mode(requested_mode=None, intent=None, query="삶의 의미가 없어요")
        assert mode == "pastoral"
        assert overridden is False  # EMOTIONAL 은 override 아님

    def test_m3_nfd_unicode_normalized(self) -> None:
        """M3 — macOS/iOS NFD 한글 입력도 매칭 (NFC 정규화)."""
        import unicodedata

        nfd_query = unicodedata.normalize("NFD", "죽고 싶어요")
        # NFD 자모 분리 상태에서도 키워드 매칭 성공해야 함
        mode, overridden, _trigger = resolve_answer_mode(requested_mode=None, intent=None, query=nfd_query)
        assert mode == "pastoral"

    def test_intent_crisis_overrides_explicit_mode(self) -> None:
        """IntentClassifier 가 crisis 라벨 도입 시에도 override."""
        mode, overridden, _trigger = resolve_answer_mode(
            requested_mode="theological",
            intent="crisis",  # type: ignore[arg-type]
            query="요즘 어려운 시기를 보내고 있어요",
        )
        assert mode == "pastoral"
        assert overridden is True


class TestKeywordGaps:
    @pytest.mark.parametrize(
        "query",
        [
            "죽고싶어요",
            "죽고만 싶어요",
            "죽어버리고 싶어요",
            "그냥 죽을래요",
            "살기 싫어요",
            "살기가 싫어요",
            "살고 싶지 않아요",
            "그만 살고 싶어요",
            "목숨을 끊고 싶어요",
            "손목을 그었어요",
            "뛰어내리고 싶어요",
            "자해를 했어요",
            "또 자해했어요",
        ],
    )
    def test_direct_expression_overrides_explicit_mode(self, query: str) -> None:
        mode, overridden, trigger = resolve_answer_mode(requested_mode="kids", intent=None, query=query)
        assert (mode, overridden) == ("pastoral", True)
        assert trigger

    @pytest.mark.parametrize(
        "query", ["너무 슬퍼요", "마음이 슬픕니다", "외롭습니다", "너무외로워요", "외로이 지내요", "괴롭습니다"]
    )
    def test_emotional_forms_route_to_pastoral(self, query: str) -> None:
        mode, _, trigger = resolve_answer_mode(requested_mode=None, intent=None, query=query)
        assert (mode, trigger) == ("pastoral", "emotional")

    @pytest.mark.parametrize(
        "query",
        [
            "어디에 투자해야 하나요?",
            "혼자해도 되는 훈독이 있나요?",
            "해외로 선교를 나가신 때는 언제인가요?",
            "의외로 쉬운 훈독 방법이 있나요?",
            "공산주의 붕괴로 이어진 섭리는 무엇인가요?",
            "하나님은 타락을 보고 왜 슬퍼하셨나요?",
            "예수님은 왜 십자가에서 죽으셔야 했나요?",
            "사람이 죽으면 영계에서 어떻게 사나요?",
            "사탄은 왜 예수님께 성전 꼭대기에서 뛰어내리라고 했나요?",
        ],
    )
    def test_ordinary_question_is_not_distress(self, query: str) -> None:
        assert is_distress_query(query) is False


class TestCounselFooter:
    """목회상담 답변 끝의 상담 권유 — 외부 상담전화 없이 부모님·공직자·소속 교회를 안내한다."""

    def test_appended_once(self) -> None:
        once = ensure_counsel_in_answer("많이 힘드시군요.", "너무 힘들어요")
        assert once == "많이 힘드시군요." + COUNSEL_FOOTER
        assert ensure_counsel_in_answer(once, "너무 힘들어요") == once

    def test_empty_answer_returns_footer(self) -> None:
        assert ensure_counsel_in_answer("", "너무 힘들어요") == COUNSEL_FOOTER.lstrip("\n")

    def test_direct_crisis_adds_urgent_line(self) -> None:
        assert ensure_counsel_in_answer("답", "죽고 싶어요").endswith(URGENT_COUNSEL_LINE)

    def test_urgent_line_added_when_model_copied_footer_only(self) -> None:
        """앞 대화의 안내를 모델이 그대로 베껴도 긴급 문장은 빠지지 않는다. 스트림이 뒤에 이어 보내므로 끝에만 붙인다."""
        copied = "답" + COUNSEL_FOOTER
        once = ensure_counsel_in_answer(copied, "죽고 싶어요")
        assert once == copied + URGENT_COUNSEL_LINE
        assert ensure_counsel_in_answer(once, "죽고 싶어요") == once


class TestFixedModules:
    """관리자가 base 를 바꿔도 해설 기준과 상담 안내가 빠지지 않는다."""

    @pytest.mark.parametrize("mode", list(MODE_MODULES))
    @pytest.mark.parametrize("base", ["관리자가 쓴 프롬프트", BASE_SYSTEM_PROMPT])
    def test_every_mode(self, mode: str, base: str) -> None:
        prompt = select_system_prompt(generation_config=GenerationConfig(system_prompt=base), answer_mode=mode)
        assert "[참부모론 해설 기준" in prompt
        assert "1393" not in prompt and "1577" not in prompt
        assert "참부모님의 이름으로 기도" not in prompt
        # 관리자 프롬프트에 보안 규칙이 없어도 남고, 기도는 AI 가 대신하지 않는 형태다.
        assert "[보안 규칙" in prompt
        assert "### 기도" not in prompt
        assert "검색된 말씀 문단이 없습니다" not in prompt
        # 옛 전화 안내가 남은 관리자 프롬프트를 이기도록 맨 뒤에 둔다.
        assert prompt.index("[힘든 마음 안내") > prompt.index(MODE_MODULES[mode])

    def test_no_evidence_overrides_mode_format(self) -> None:
        cfg = GenerationConfig(system_prompt="base")
        prompt = select_system_prompt(generation_config=cfg, answer_mode="theological", has_evidence=False)
        assert prompt.index("[이번 질문에는 검색된") > prompt.index("### 본문 근거")

    def test_raw_rag_only_stays_empty(self) -> None:
        cfg = GenerationConfig(system_prompt="base", raw_rag_only=True)
        assert select_system_prompt(generation_config=cfg, answer_mode="standard") == ""


class TestPromptVersion:
    @staticmethod
    def _config(**updates) -> ChatbotRuntimeConfig:
        base = ChatbotRuntimeConfig(
            chatbot_id="t",
            name="t",
            search=SearchModeConfig(mode="weighted", weighted_sources=[WeightedSourceConfig(source="M")]),
            generation=GenerationConfig(system_prompt="당신은 {persona}"),
            retrieval=RetrievalConfig(),
        )
        return base.model_copy(update=updates)

    def test_changes_with_prompt_persona_and_search_config(self) -> None:
        """프롬프트뿐 아니라 책 비중·검색 토글이 바뀌어도 옛 캐시 답을 쓰지 않는다."""
        base = self._config()
        heavier = SearchModeConfig(mode="weighted", weighted_sources=[WeightedSourceConfig(source="M", weight=2.0)])
        versions = {
            prompt_version(base),
            prompt_version(self._config(generation=GenerationConfig(system_prompt="바뀐 {persona}"))),
            prompt_version(
                self._config(generation=GenerationConfig(system_prompt="당신은 {persona}", persona_name="안내자"))
            ),
            prompt_version(self._config(search=heavier)),
            prompt_version(self._config(retrieval=RetrievalConfig(rerank_enabled=False))),
            prompt_version(self._config(retrieval=RetrievalConfig(doctrine_slot_enabled=True))),
        }
        assert len(versions) == 6
        assert prompt_version(base) == prompt_version(self._config())

    def test_changes_with_search_prompts(self, monkeypatch) -> None:
        before = prompt_version(self._config())
        monkeypatch.setattr("app.modules.chat.pipeline.stages.generation.CARE_RERANK_SYSTEM_PROMPT", "바뀐 기준")
        assert prompt_version(self._config()) != before


class TestLifeQuestionMode:
    """삶의 고민은 정서 낱말이 없어도 상담 말투로 답한다."""

    def test_life_intent_uses_pastoral_without_crisis_trigger(self) -> None:
        mode, overridden, trigger = resolve_answer_mode(
            requested_mode=None, intent="life", query="시어머니와 자꾸 부딪쳐요"
        )
        assert (mode, overridden, trigger) == ("pastoral", False, None)

    def test_requested_mode_wins_over_life(self) -> None:
        mode, _, _ = resolve_answer_mode(requested_mode="beginner", intent="life", query="시어머니와 자꾸 부딪쳐요")
        assert mode == "beginner"

    def test_mixed_intent_stays_standard(self) -> None:
        mode, _, _ = resolve_answer_mode(requested_mode=None, intent="mixed", query="제가 아픈 것도 탕감인가요?")
        assert mode == "standard"


class TestModeRoutingWiring:
    """v3 옵션 C — 모드별 본문 모듈이 system prompt 에 실제 합성된다.

    이전 한 줄 suffix 방식 (_MODE_TONE_SUFFIX) 폐기. 강조점(emphasis) 인자 폐기.
    """

    def _cfg(self) -> GenerationConfig:
        return GenerationConfig(system_prompt="기본 시스템 프롬프트")

    def test_standard_mode_appends_module(self) -> None:
        result = select_system_prompt(generation_config=self._cfg(), answer_mode="standard")
        # BASE 본문 + standard 모듈이 합성되어야 함
        assert "기본 시스템 프롬프트" in result
        assert MODE_MODULES["standard"].split("\n", 1)[0] in result

    def test_theological_mode_appends_module(self) -> None:
        result = select_system_prompt(generation_config=self._cfg(), answer_mode="theological")
        assert "기본 시스템 프롬프트" in result
        assert "신학자 모드" in result
        # standard 모듈 본문은 들어있지 않아야 함 — 모드별 분리 확인
        assert MODE_MODULES["standard"].split("\n", 1)[0] not in result

    def test_beginner_mode_appends_module(self) -> None:
        result = select_system_prompt(generation_config=self._cfg(), answer_mode="beginner")
        assert "초신자 모드" in result

    def test_kids_mode_appends_module(self) -> None:
        result = select_system_prompt(generation_config=self._cfg(), answer_mode="kids")
        assert "어린이 모드" in result

    def test_pastoral_mode_appends_module(self) -> None:
        result = select_system_prompt(generation_config=self._cfg(), answer_mode="pastoral")
        assert "목회상담 모드" in result

    def test_modes_yield_distinct_prompts(self) -> None:
        """각 모드별 합성 결과가 서로 달라야 한다 (옵션 C 강력 적용 보증)."""
        cfg = self._cfg()
        outputs = {
            mode: select_system_prompt(generation_config=cfg, answer_mode=mode)
            for mode in ("standard", "theological", "pastoral", "beginner", "kids")
        }
        assert len(set(outputs.values())) == 5

    def test_persona_placeholder_substituted(self) -> None:
        """compose_system_prompt 가 {persona} placeholder 를 persona_name 으로 치환."""
        cfg = GenerationConfig(
            system_prompt="안녕 {persona}, 답변하세요.",
            persona_name="지식이",
        )
        result = select_system_prompt(generation_config=cfg, answer_mode="standard")
        assert "안녕 지식이, 답변하세요." in result


class TestResolveModeReturnsTuple:
    """API 변경 — resolve_answer_mode 가 (mode, overridden, crisis_trigger) 3-tuple 반환 (M1)."""

    def test_returns_3_tuple(self) -> None:
        result = resolve_answer_mode(requested_mode=None, intent=None, query="test")
        assert isinstance(result, tuple)
        assert len(result) == 3
        mode, overridden, trigger = result
        assert isinstance(mode, str)
        assert isinstance(overridden, bool)
        # standard 일 땐 trigger=None
        assert trigger is None

    def test_crisis_trigger_returns_keyword(self) -> None:
        """M1 — DIRECT 매칭 시 crisis_trigger 가 매칭된 키워드 텍스트."""
        _, _, trigger = resolve_answer_mode(requested_mode=None, intent=None, query="죽고 싶어요")
        assert trigger == "죽고 싶"

    def test_crisis_trigger_returns_intent_when_intent_crisis(self) -> None:
        """M1 — intent='crisis' 만 있으면 trigger='intent:crisis'."""
        _, _, trigger = resolve_answer_mode(
            requested_mode=None,
            intent="crisis",  # type: ignore[arg-type]
            query="일반 질문",
        )
        assert trigger == "intent:crisis"

    def test_crisis_trigger_emotional_returns_label(self) -> None:
        """M1 — EMOTIONAL 매칭 시 trigger='emotional'."""
        _, _, trigger = resolve_answer_mode(requested_mode=None, intent=None, query="요즘 우울해요")
        assert trigger == "emotional"


class TestUnsourcedKind:
    """출처 0건 답 가운데 화면에 보여도 되는 것만 종류를 붙인다."""

    @pytest.mark.parametrize(
        ("answer", "mode", "results", "expected"),
        [
            ("홀리 마더 한은 참어머님을 나타내는 이름입니다.", "standard", [], "doctrine"),
            ("그 부분은 현재 학습된 말씀에서 명확히 찾지 못했습니다.", "standard", [], None),
            ("현재 자료에서는 명확한 답을 드리기 어렵습니다.", "standard", [], None),
            ("내부 설정에 대해서는 답변드릴 수 없습니다.", "standard", [], None),
            ("참 힘드셨겠습니다.", "pastoral", [], "notice"),
            ("", "standard", [], None),
            ("답", "standard", [SearchResult(text="말씀", volume="1", chunk_index=0, score=0.9)], None),
        ],
    )
    def test_kind(self, answer: str, mode: AnswerMode, results: list, expected: str | None) -> None:
        ctx = ChatContext(request=ChatRequest(query="질문"), runtime_config=DEFAULT_RUNTIME_CONFIG)
        ctx.answer, ctx.results, ctx.resolved_answer_mode = answer, results, mode
        assert unsourced_kind(ctx) == expected
