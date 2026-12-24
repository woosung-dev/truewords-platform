"""챗봇 설정 Service."""

import uuid

from app.core.errors import ConflictError, NotFoundError
from app.modules.admin.service import AdminService
from app.modules.chat.prompt import BASE_SYSTEM_PROMPT
from app.modules.chatbot.models import ChatbotConfig
from app.modules.chatbot.repository import ChatbotRepository
from app.modules.chatbot.runtime_config import (
    ChatbotRuntimeConfig,
    GenerationConfig,
    RetrievalConfig,
    SearchModeConfig,
    TierConfig,
    WeightedSourceConfig,
)
from app.modules.chatbot.schemas import (
    ChatbotConfigCreate,
    ChatbotConfigUpdate,
    SearchTiersConfig,
)

# search_tiers JSON 에 키가 없을 때 쓰는 값. 관리자 응답(SearchTiersConfig 직렬화)과
# 같은 기본값을 써야 화면에 보이는 값과 런타임 값이 어긋나지 않는다.
_TIERS_DEFAULTS = SearchTiersConfig()


class ChatbotService:
    def __init__(self, repo: ChatbotRepository) -> None:
        self.repo = repo

    async def list_active(self) -> list[ChatbotConfig]:
        return await self.repo.list_active()

    async def list_all(self) -> list[ChatbotConfig]:
        return await self.repo.list_all()

    async def list_paginated(
        self, limit: int = 20, offset: int = 0, active_only: bool = False
    ) -> tuple[list[ChatbotConfig], int]:
        """페이지네이션된 목록 + 같은 필터의 총 개수."""
        items = await self.repo.list_paginated(limit=limit, offset=offset, active_only=active_only)
        total = await self.repo.count_all(active_only=active_only)
        return items, total

    async def get_by_id(self, config_id: uuid.UUID) -> ChatbotConfig:
        """단건 조회. 없으면 404."""
        config = await self.repo.get_by_id(config_id)
        if config is None:
            raise NotFoundError(
                detail="챗봇 설정을 찾을 수 없습니다",
            )
        return config

    async def get_config_id(self, chatbot_id: str | None) -> uuid.UUID | None:
        """chatbot_id로 DB PK를 조회."""
        if chatbot_id is None:
            return None
        config = await self.repo.get_by_chatbot_id(chatbot_id)
        return config.id if config else None

    async def build_runtime_config(self, chatbot_id: str | None) -> ChatbotRuntimeConfig | None:
        """ChatbotConfig → ChatbotRuntimeConfig (불변 단일 객체) 조립.

        chatbot_id is None  → None 반환 (router 측에서 시스템 기본값 분기)
        config 미존재       → HTTPException 404
        빈 system_prompt    → BASE_SYSTEM_PROMPT fallback
        persona_name        → GenerationStage 의 compose_system_prompt 에서 {persona} 치환
        search_tiers JSON   → SearchModeConfig + RetrievalConfig 분리

        audit P1-7 (2026-05-15): 함수 안 lazy import (`from app.modules.chat.prompt`,
        `from app.modules.chatbot.runtime_config`) 를 module-level 로 승격. chat ↔ chatbot
        의존 그래프 점검 결과 `chat.prompt → search.hybrid → leaf` 단방향 OK.
        """
        if chatbot_id is None:
            return None
        record = await self.repo.get_by_chatbot_id(chatbot_id)
        if record is None:
            raise NotFoundError(
                detail=f"chatbot_id '{chatbot_id}'를 찾을 수 없습니다",
            )

        raw = record.search_tiers or {}
        mode_str = raw.get("search_mode") or raw.get("mode") or "cascading"
        tiers_in = raw.get("tiers", []) or []
        tiers = [
            TierConfig(
                sources=list(t.get("sources", [])),
                min_results=t.get("min_results", 3),
                score_threshold=t.get("score_threshold", 0.1),
            )
            for t in tiers_in
        ]
        weighted_sources_in = raw.get("weighted_sources", []) or []
        weighted_sources = [
            WeightedSourceConfig(
                source=ws.get("source", ""),
                weight=ws.get("weight", 1.0),
                score_threshold=ws.get("score_threshold", 0.1),
            )
            for ws in weighted_sources_in
        ]

        base_prompt = (record.system_prompt or "").strip() or BASE_SYSTEM_PROMPT
        persona = (record.persona_name or "").strip() or None

        return ChatbotRuntimeConfig(
            chatbot_id=record.chatbot_id,
            name=record.display_name,
            search=SearchModeConfig(
                mode=mode_str,
                tiers=tiers,
                weighted_sources=weighted_sources,
                equal_slots=raw.get("equal_slots_enabled", _TIERS_DEFAULTS.equal_slots_enabled),
            ),
            generation=GenerationConfig(
                system_prompt=base_prompt,
                persona_name=persona,
                # 레드팀 시연 — search_tiers JSONB 의 raw_rag_only 플래그 (마이그레이션 없이 재사용).
                raw_rag_only=raw.get("raw_rag_only", _TIERS_DEFAULTS.raw_rag_only),
            ),
            retrieval=RetrievalConfig(
                rerank_enabled=raw.get("rerank_enabled", _TIERS_DEFAULTS.rerank_enabled),
                query_rewrite_enabled=raw.get("query_rewrite_enabled", _TIERS_DEFAULTS.query_rewrite_enabled),
                # 봇별 멀티턴 토글 (search_tiers JSONB 안에 저장, 마이그레이션 없이 재사용).
                multiturn_enabled=raw.get("multiturn_enabled", _TIERS_DEFAULTS.multiturn_enabled),
                doctrine_slot_enabled=raw.get("doctrine_slot_enabled", _TIERS_DEFAULTS.doctrine_slot_enabled),
            ),
            # P1-F: search_tiers JSONB 안에 함께 저장된 신학 입장 텍스트 (선택).
            theological_stance=raw.get("theological_stance"),
        )

    async def get_raw_search_tiers(self, chatbot_id: str | None) -> dict | None:
        """저장된 search_tiers JSON 원본. 봇이 없거나 chatbot_id=None 이면 None.

        관리자 rag-trace 가 "키가 없어 기본값으로 해석됨" 같은 설정 이유를
        보여 주는 데만 쓴다. 런타임 동작은 build_runtime_config 가 결정한다.
        """
        if chatbot_id is None:
            return None
        record = await self.repo.get_by_chatbot_id(chatbot_id)
        if record is None:
            return None
        return dict(record.search_tiers or {})

    async def create(self, data: ChatbotConfigCreate, *, commit: bool = True) -> ChatbotConfig:
        existing = await self.repo.get_by_chatbot_id(data.chatbot_id)
        if existing:
            raise ConflictError(
                detail=f"chatbot_id '{data.chatbot_id}' 이미 존재합니다",
            )
        # SearchTiersConfig → dict 변환 (JSONB 저장)
        dump = data.model_dump()
        dump["search_tiers"] = (
            dump["search_tiers"] if isinstance(dump["search_tiers"], dict) else data.search_tiers.model_dump()
        )
        config = ChatbotConfig(**dump)
        saved = await self.repo.create(config)
        if commit:
            await self.repo.commit()
        return saved

    async def update(self, config_id: uuid.UUID, data: ChatbotConfigUpdate, *, commit: bool = True) -> ChatbotConfig:
        config = await self.repo.get_by_id(config_id)
        if config is None:
            raise NotFoundError(
                detail="챗봇 설정을 찾을 수 없습니다",
            )
        updates = data.model_dump(exclude_unset=True)
        if data.search_tiers is not None:
            # 보낸 필드만 저장값 위에 덮는다. 통째로 교체하면 보내지 않은 키
            # (rerank_enabled, theological_stance 등 스키마 밖 키)가 사라져
            # 런타임 기본값으로 실효 동작이 바뀐다. tiers 같은 목록은 보낸 값으로 교체.
            st = data.search_tiers
            sent = st.model_dump(include=set(st.model_fields_set))
            updates["search_tiers"] = {**(config.search_tiers or {}), **sent}
        updated = await self.repo.update(config, updates)
        if commit:
            await self.repo.commit()
        return updated

    async def create_with_audit(
        self, data: ChatbotConfigCreate, audit: AdminService, actor_id: uuid.UUID
    ) -> ChatbotConfig:
        config = await self.create(data, commit=False)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="chatbot_config.create",
            target_table="chatbot_configs",
            target_id=config.id,
            changes=data.model_dump(mode="json"),
        )
        return config

    async def update_with_audit(
        self, config_id: uuid.UUID, data: ChatbotConfigUpdate, audit: AdminService, actor_id: uuid.UUID
    ) -> ChatbotConfig:
        config = await self.update(config_id, data, commit=False)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="chatbot_config.update",
            target_table="chatbot_configs",
            target_id=config_id,
            changes=data.model_dump(exclude_unset=True, mode="json"),
        )
        return config
