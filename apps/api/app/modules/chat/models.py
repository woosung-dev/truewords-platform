"""채팅 도메인 DB 모델: 세션, 메시지, 검색 이벤트, 인용, 피드백."""

import enum
import uuid
from datetime import datetime

from sqlmodel import Field, SQLModel, Column
from sqlalchemy import JSON, Text, UniqueConstraint

from app.core.common.clock import utcnow


class MessageRole(str, enum.Enum):
    USER = "user"
    ASSISTANT = "assistant"


class FeedbackType(str, enum.Enum):
    # 긍정 — HELPFUL 은 "그냥 좋아요/기타" 기본 버킷, 나머지는 세분 사유.
    HELPFUL = "helpful"
    ACCURATE = "accurate"
    WELL_CITED = "well_cited"
    EASY_TO_UNDERSTAND = "easy_to_understand"
    COMFORTING = "comforting"
    # 부정
    INACCURATE = "inaccurate"
    MISSING_CITATION = "missing_citation"
    IRRELEVANT = "irrelevant"
    OTHER = "other"


class ResearchSession(SQLModel, table=True):
    __tablename__ = "research_sessions"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    # 로그인 사용자(AdminUser) 귀속 — 대화 기록 목록 조회 키. 익명 세션은 NULL.
    user_id: uuid.UUID | None = Field(default=None, index=True)
    chatbot_config_id: uuid.UUID | None = Field(default=None, foreign_key="chatbot_configs.id", index=True)
    client_fingerprint: str | None = None
    organization_id: uuid.UUID | None = None
    # 레드팀 시연 — 루트 페이지 게이트에서 받는 참여자 식별 정보 (세션 귀속·추적용).
    participant_name: str | None = Field(default=None, max_length=128, index=True)
    participant_category: str | None = Field(default=None, max_length=128, index=True)
    started_at: datetime = Field(
        default_factory=utcnow, index=True
    )
    ended_at: datetime | None = None


class SessionMessage(SQLModel, table=True):
    __tablename__ = "session_messages"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    session_id: uuid.UUID = Field(foreign_key="research_sessions.id", index=True)
    role: MessageRole
    content: str = Field(sa_column=Column(Text))
    token_count: int | None = None
    # R1 Phase 3 N7: 파이프라인 버전 태그.
    # default=1 (legacy/backfill 의미), 신규 코드는 항상 명시적 2 주입.
    pipeline_version: int = Field(default=1, index=False)
    created_at: datetime = Field(
        default_factory=utcnow, index=True
    )
    # M1 — 측정 인프라 (Cross-review #2 Opus W4-blocking).
    # 답변 단위로 어떤 페르소나/위기 신호가 작동했는지 영속화 → A/B 효과 분석 가능.
    # 모두 nullable — assistant message 만 채움 (user 는 None).
    requested_answer_mode: str | None = Field(default=None, max_length=32)
    resolved_answer_mode: str | None = Field(default=None, max_length=32, index=True)
    persona_overridden: bool | None = Field(default=None)
    crisis_trigger: str | None = Field(default=None, max_length=128)


class SearchEvent(SQLModel, table=True):
    __tablename__ = "search_events"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    message_id: uuid.UUID = Field(foreign_key="session_messages.id", index=True)
    query_text: str = Field(sa_column=Column(Text))
    rewritten_query: str | None = Field(default=None, sa_column=Column(Text))
    applied_filters: dict = Field(default_factory=dict, sa_column=Column(JSON))
    search_tier: int = 0
    total_results: int = 0
    latency_ms: int = 0
    qdrant_request_id: str | None = None
    created_at: datetime = Field(default_factory=utcnow)


class AnswerCitation(SQLModel, table=True):
    __tablename__ = "answer_citations"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    message_id: uuid.UUID = Field(foreign_key="session_messages.id", index=True)
    source: str  # A, B, C
    # volume 은 Qdrant 의 문자열 권 식별자(예: "001권") 를 강제 캐스팅한 정수.
    # R3 PoC: 원본 문자열 보존을 위해 volume_raw 컬럼 추가 (2단계 마이그레이션 1단계).
    volume: int
    volume_raw: str | None = Field(default=None, max_length=255)
    chapter: str | None = None
    text_snippet: str = Field(sa_column=Column(Text))
    relevance_score: float = 0.0
    rank_position: int = 0
    created_at: datetime = Field(default_factory=utcnow)


class AnswerFeedback(SQLModel, table=True):
    """답변 피드백(좋아요/싫어요) — 익명 세션별 메시지당 현재 상태 1행.

    Unique (message_id, user_session_id) — 한 세션이 한 메시지에 좋아요 XOR 싫어요
    최대 1개만 유지. 재클릭 취소는 row delete, 좋아요↔싫어요 전환은 UPDATE(교체).
    append-only 가 아니라 upsert 로 관리한다 (MessageReaction 과 동일한 세션 쿠키 사용).
    """

    __tablename__ = "answer_feedback"
    __table_args__ = (
        UniqueConstraint(
            "message_id",
            "user_session_id",
            name="uq_answer_feedback_session_message",
        ),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    message_id: uuid.UUID = Field(foreign_key="session_messages.id", index=True)
    # 비로그인 익명 세션 식별자 — HttpOnly 쿠키 tw_anon_session (anon_session.py 발급).
    user_session_id: str = Field(index=True, max_length=128)
    feedback_type: FeedbackType
    comment: str | None = None
    user_id: uuid.UUID | None = None  # 미래 확장용
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(
        default_factory=utcnow,
        sa_column_kwargs={"onupdate": utcnow},
    )


class MessageReactionKind(str, enum.Enum):
    """P1-A — 답변 즉시 토글 3종.

    AnswerFeedback (자유서술 + 운영자 라벨링용) 과 분리. 사용자는 1-탭으로
    👍 / 👎 / 💾 를 즉시 누른다. ADR-46 §C.3 답변 평가 영역.
    """

    THUMBS_UP = "thumbs_up"
    THUMBS_DOWN = "thumbs_down"
    SAVE = "save"


class MessageReaction(SQLModel, table=True):
    """P1-A — 사용자 즉시 반응 (👍/👎/💾).

    Unique (message_id, user_session_id, kind) — 동일 사용자 동일 메시지에 같은
    반응 중복 저장 방지. 토글 해제 시 row delete.
    API 제거, 운영 테이블·행은 보존(삭제 결정 전까지). Alembic 메타데이터를 DB 와 맞추려고 모델만 남긴다.
    """

    __tablename__ = "chat_message_reactions"
    __table_args__ = (
        UniqueConstraint("message_id", "user_session_id", "kind", name="uq_message_reaction_user_kind"),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    message_id: uuid.UUID = Field(foreign_key="session_messages.id", ondelete="CASCADE", index=True)
    # 비로그인 사용자도 토글 가능 — 클라이언트가 보내는 fingerprint/cookie 기반 id.
    user_session_id: str = Field(index=True, max_length=128)
    kind: MessageReactionKind
    created_at: datetime = Field(default_factory=utcnow)


# PoC 정리 (2026-04-29) — P1-K AnswerReview/ReviewLabel + P1-H ChatMessageNote 제거.
# 운영 인력 (신학 자문 4명) 확보 시점 / 사용자 노트 시나리오 본격 시점에 재추가.
