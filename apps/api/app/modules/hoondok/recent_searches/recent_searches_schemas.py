"""최근 검색 계약 (API-HD-122~125).

검색어는 앞뒤 공백을 지우고 1~200자(웹 SEARCH_MAX_LENGTH)만 받는다. 사용자마다 최근 10개만 남긴다.
검색어는 주소(쿼리·경로)로 받지 않는다 — 접근 로그에 남지 않게 본문으로만 받고, 한 개 지우기는 행 id 로 받는다.
"""

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

RECENT_MAX = 10  # 사용자마다 남기는 최근 검색 수
QUERY_LENGTH_MAX = 200  # 웹 SEARCH_MAX_LENGTH 와 같다

SearchQuery = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=QUERY_LENGTH_MAX)]


class RecentSearch(BaseModel):
    id: uuid.UUID
    query: str
    searched_at: datetime


class RecentSearches(BaseModel):
    """최근 것이 앞이다. 없으면 items=[]."""

    items: list[RecentSearch]


class RecentSearchesInput(BaseModel):
    """API-HD-123 본문. queries 앞쪽이 최근 검색이다(기기 값 올리기는 여러 개, 화면 검색은 한 개).

    같은 말은 하나로 줄여 맨 앞(최근)으로 옮긴다.
    """

    model_config = ConfigDict(extra="forbid")

    queries: list[SearchQuery] = Field(min_length=1, max_length=RECENT_MAX)
