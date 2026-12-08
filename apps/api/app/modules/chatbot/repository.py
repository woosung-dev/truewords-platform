"""챗봇 설정 Repository."""

import uuid
from datetime import timedelta

from sqlalchemy import func, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.core.common.clock import utcnow
from app.modules.chatbot.models import ChatbotConfig


class ChatbotRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_chatbot_id(self, chatbot_id: str) -> ChatbotConfig | None:
        result = await self.session.execute(
            select(ChatbotConfig).where(ChatbotConfig.chatbot_id == chatbot_id)
        )
        return result.scalar_one_or_none()

    async def get_by_id(self, config_id: uuid.UUID) -> ChatbotConfig | None:
        result = await self.session.execute(
            select(ChatbotConfig).where(ChatbotConfig.id == config_id)
        )
        return result.scalar_one_or_none()

    async def list_active(self) -> list[ChatbotConfig]:
        result = await self.session.execute(
            select(ChatbotConfig).where(ChatbotConfig.is_active == True)
        )
        return list(result.scalars().all())

    async def list_all(self) -> list[ChatbotConfig]:
        result = await self.session.execute(select(ChatbotConfig))
        return list(result.scalars().all())

    async def list_paginated(
        self, limit: int = 20, offset: int = 0, active_only: bool = False
    ) -> list[ChatbotConfig]:
        """페이지네이션 목록 조회 (created_at DESC). 필터는 자르기 전에 건다."""
        query = select(ChatbotConfig)
        if active_only:
            query = query.where(ChatbotConfig.is_active == True)
        result = await self.session.execute(
            query.order_by(col(ChatbotConfig.created_at).desc()).limit(limit).offset(offset)
        )
        return list(result.scalars().all())

    async def count_all(self, active_only: bool = False) -> int:
        """챗봇 설정 개수. active_only 면 활성만 센다."""
        query = select(func.count()).select_from(ChatbotConfig)
        if active_only:
            query = query.where(ChatbotConfig.is_active == True)
        result = await self.session.execute(query)
        return result.scalar_one()

    async def create(self, config: ChatbotConfig) -> ChatbotConfig:
        self.session.add(config)
        await self.session.flush()
        return config

    async def update(
        self, config: ChatbotConfig, updates: dict
    ) -> ChatbotConfig:
        for key, value in updates.items():
            if value is not None:
                setattr(config, key, value)
        config.updated_at = utcnow()
        await self.session.flush()
        return config

    async def commit(self) -> None:
        await self.session.commit()

    async def get_top_queries_for_bot(
        self,
        chatbot_config_id: uuid.UUID,
        days: int = 30,
        limit: int = 10,
    ) -> list[dict]:
        """특정 봇에 들어온 최근 N일 질문 top-N (counts).

        cron job 의 추천 질문 생성을 위해 사용. user role 메시지 기준으로 봇별 필터.
        analytics_repository.get_top_queries 와 달리 chatbot_config_id 로 격리.
        훈독 사용자(users)의 AI 질문은 "내 계정에서만" 보이는 비공개 기록이라 제외한다 — 결과가
        GET /chatbots 로 익명에게 공개되므로 남의 질문이 추천 질문으로 새지 않게 한다.
        """
        cutoff = utcnow() - timedelta(days=days)
        result = await self.session.execute(
            text(
                """
                SELECT sm.content AS query_text, COUNT(*) AS count
                FROM session_messages sm
                JOIN research_sessions rs ON rs.id = sm.session_id
                WHERE rs.chatbot_config_id = :bot_id
                  AND sm.role = 'USER'
                  AND sm.created_at >= :cutoff
                  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = rs.user_id)
                GROUP BY sm.content
                ORDER BY count DESC, sm.content
                LIMIT :limit
                """
            ),
            {"bot_id": chatbot_config_id, "cutoff": cutoff, "limit": limit},
        )
        return [
            {"query_text": row.query_text, "count": row.count}
            for row in result.all()
        ]

    async def update_suggested_questions(
        self,
        config: ChatbotConfig,
        questions: list[str],
    ) -> ChatbotConfig:
        """추천 질문 + 갱신 시각 저장. cron job 전용."""
        config.suggested_questions = questions
        config.suggested_at = utcnow()
        await self.session.flush()
        return config
