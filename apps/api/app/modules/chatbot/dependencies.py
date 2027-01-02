"""챗봇 DI 조립."""

from typing import Annotated

from fastapi import Depends

from app.core.common.database import DbSession
from app.modules.chatbot.repository import ChatbotRepository
from app.modules.chatbot.service import ChatbotService


async def get_chatbot_repository(
    session: DbSession,
) -> ChatbotRepository:
    return ChatbotRepository(session)


async def get_chatbot_service(
    repo: Annotated[ChatbotRepository, Depends(get_chatbot_repository)],
) -> ChatbotService:
    return ChatbotService(repo)
