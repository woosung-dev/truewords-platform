"""나만의 모음 API (API-HD-100~106·111·112, ENT-HD-031·032).

전부 `hoondok_token` 로그인 필수·본인 것만이고 쓰기는 CSRF 헤더(X-Requested-With)를 요구한다.
모음은 본인만 보므로 응답은 `Cache-Control: private, no-store` 다.
`/hoondok/words/{volume:path}` greedy 라우트와 겹치지 않게 `/hoondok/me/*` 아래에 둔다.
"""

import uuid

from fastapi import APIRouter, Depends, Response, status

from app.modules.hoondok.collections.collections_schemas import (
    CardCollectionsInput,
    CardCollectionsResponse,
    CollectionDetail,
    CollectionListResponse,
    CollectionNameInput,
    CollectionSummary,
    MeditationCardCollectionsResponse,
)
from app.modules.hoondok.collections.collections_service import CardCollectionService
from app.modules.hoondok.dependencies import get_card_collection_service
from app.modules.identity.dependencies import get_current_user, verify_csrf
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"])


def _no_store(response: Response) -> None:
    # 모음 이름·담은 책갈피는 본인 기록이라 브라우저·중간 캐시에 남기지 않는다.
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/me/collections", response_model=CollectionListResponse)
async def list_collections(
    response: Response,
    user: User = Depends(get_current_user),
    service: CardCollectionService = Depends(get_card_collection_service),
) -> CollectionListResponse:
    """API-HD-100 내 모음 전부. 기본 모음이 없으면 이때 만든다. 기본 모음이 맨 위. 401 미인증."""
    _no_store(response)
    return await service.list_collections(user.id)


@router.post(
    "/me/collections",
    response_model=CollectionSummary,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
)
async def create_collection(
    data: CollectionNameInput,
    response: Response,
    user: User = Depends(get_current_user),
    service: CardCollectionService = Depends(get_card_collection_service),
) -> CollectionSummary:
    """API-HD-101 새 모음. 422 빈 이름·20자 초과, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.create(user.id, data)


@router.get("/me/collections/{collection_id}", response_model=CollectionDetail)
async def get_collection(
    collection_id: uuid.UUID,
    response: Response,
    user: User = Depends(get_current_user),
    service: CardCollectionService = Depends(get_card_collection_service),
) -> CollectionDetail:
    """API-HD-102 모음 하나 + 담긴 책갈피·훈독 카드(최근 담은 것 먼저). 404 없음·남의 모음, 401 미인증."""
    _no_store(response)
    return await service.detail(user.id, collection_id)


@router.patch(
    "/me/collections/{collection_id}",
    response_model=CollectionSummary,
    dependencies=[Depends(verify_csrf)],
)
async def rename_collection(
    collection_id: uuid.UUID,
    data: CollectionNameInput,
    response: Response,
    user: User = Depends(get_current_user),
    service: CardCollectionService = Depends(get_card_collection_service),
) -> CollectionSummary:
    """API-HD-103 이름 바꾸기(기본 모음도 된다). 404 없음·남의 모음, 422 이름, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.rename(user.id, collection_id, data)


@router.delete(
    "/me/collections/{collection_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
)
async def delete_collection(
    collection_id: uuid.UUID,
    response: Response,
    user: User = Depends(get_current_user),
    service: CardCollectionService = Depends(get_card_collection_service),
) -> None:
    """API-HD-104 모음 지우기(담긴 항목도 함께, 책갈피는 남는다). 409 기본 모음, 404 없음·남의 모음, 403 CSRF, 401 미인증."""
    _no_store(response)
    await service.delete(user.id, collection_id)


@router.put(
    "/me/cards/{card_id}/collections",
    response_model=CardCollectionsResponse,
    dependencies=[Depends(verify_csrf)],
)
async def set_card_collections(
    card_id: uuid.UUID,
    data: CardCollectionsInput,
    response: Response,
    user: User = Depends(get_current_user),
    service: CardCollectionService = Depends(get_card_collection_service),
) -> CardCollectionsResponse:
    """API-HD-105 이 책갈피가 속할 모음을 한 번에 정한다(멱등, 빠진 모음에서는 뺀다).
    422 받지 않은 책갈피, 404 없음·남의 모음, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.set_card_collections(user.id, card_id, data.collection_ids)


@router.delete(
    "/me/collections/{collection_id}/items/{card_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
)
async def remove_collection_card(
    collection_id: uuid.UUID,
    card_id: uuid.UUID,
    response: Response,
    user: User = Depends(get_current_user),
    service: CardCollectionService = Depends(get_card_collection_service),
) -> None:
    """API-HD-106 모음에서 한 장 빼기(담겨 있지 않아도 204). 404 없음·남의 모음, 403 CSRF, 401 미인증."""
    _no_store(response)
    await service.remove_card(user.id, collection_id, card_id)


@router.put(
    "/me/meditate/record/cards/{record_id}/collections",
    response_model=MeditationCardCollectionsResponse,
    dependencies=[Depends(verify_csrf)],
)
async def set_meditation_card_collections(
    record_id: uuid.UUID,
    data: CardCollectionsInput,
    response: Response,
    user: User = Depends(get_current_user),
    service: CardCollectionService = Depends(get_card_collection_service),
) -> MeditationCardCollectionsResponse:
    """API-HD-111 이 훈독 카드가 속할 모음을 한 번에 정한다(멱등, 빠진 모음에서는 뺀다).
    422 남기지 않은 카드, 404 없음·남의 모음, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.set_meditation_collections(user.id, record_id, data.collection_ids)


@router.delete(
    "/me/collections/{collection_id}/meditation-items/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
)
async def remove_collection_meditation_card(
    collection_id: uuid.UUID,
    record_id: uuid.UUID,
    response: Response,
    user: User = Depends(get_current_user),
    service: CardCollectionService = Depends(get_card_collection_service),
) -> None:
    """API-HD-112 모음에서 훈독 카드 한 장 빼기(담겨 있지 않아도 204). 404 없음·남의 모음, 403 CSRF, 401 미인증."""
    _no_store(response)
    await service.remove_meditation_card(user.id, collection_id, record_id)
