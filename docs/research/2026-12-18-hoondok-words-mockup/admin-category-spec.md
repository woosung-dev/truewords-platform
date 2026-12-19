# 말씀 카테고리 관리 (관리자) — 다른 세션 개발용 메모

> 상태: **제안·미구현**. 2026-12-19 보드 피드백 #3("관리자 페이지에서 카테고리를 관리할 수 있도록 만들려고 한다. 다른 세션에서 개발 가능하도록 남겨 달라")을 정리한 것. 코드·API 이름은 저장소 조사(origin/main, 2026-12-19) 기준이며 실행해 보지는 않았다.

## 1. 왜 필요한가
- **서고 필터**: 지금 시안의 서고 책 목록은 "전체 / 즐겨찾기" 두 개뿐이다. 책(저작물)이 늘면 "경전 · 말씀선집 · 원리 · 자서전 · 기념문집"처럼 묶어 보는 칸이 필요하고, 이 묶음을 코드가 아니라 관리자가 정하고 싶다.
- **후속 "질문하기" 가중 응답**: 구절이 속한 책의 카테고리 비중을 높여(예: 다른 카테고리 1:1:1:1, 해당 카테고리 6) 답하는 방식을 검토 중이다(`prd-followup-draft.md`). 이때 "책 → 카테고리" 연결이 기준이 된다.

## 2. 지금 저장소에 있는 것 (겹치는 개념 두 개)
| 개념 | 위치 | 성격 |
|-|-|-|
| **책 시리즈(series)** | `apps/api/app/modules/hoondok/reading/library_series.py` `BOOK_SERIES_TITLES`(코드 상수), 분류 규칙 `pipeline/metadata.py` `_BOOK_SERIES_RULES`, 권리 원장 `content_rights.book_series` | 서고에 보이는 "책" 단위(천성경, 평화경, 말씀선집, 2020 기념문집 …). 제목·순서가 **코드에 고정**. 관리자 화면은 표지만 바꿈(`PUT /admin/.../series/{series}/cover`, 관리자 `hoondok/rights`). |
| **데이터 소스 카테고리** | `apps/api/app/modules/datasource/models.py` `data_source_categories`(DB), 관리자 `data-sources` 카테고리 탭 | AI 질문 챗봇 검색용 분류(L 원리강론, M 3대 경전, N 자서전, O 말씀선집, B 어머니말씀, P 참부모론, Q 통일사상요강 …). Qdrant payload `source` 와 1:1. 챗봇 검색은 이미 **가중치 모드**(`search/weighted.py` `WeightedSource(source, weight)`)를 지원. |

→ 서고 카테고리를 새로 만들 때 **이 둘과의 관계를 먼저 정해야** 한다.

## 3. 제안 (추천안 표시)
1. **카테고리 원본** — (추천) 서고 전용 "말씀 카테고리" 표를 새로 두고, 각 카테고리에 연결할 데이터 소스 키(L/M/N/O…)를 선택값으로 둔다. / 대안: `data_source_categories` 를 그대로 서고에도 노출(간단하지만 챗봇용 키·이름이 사용자 화면에 그대로 나옴).
2. **책 연결** — (추천) 시리즈 하나는 카테고리 하나에만 속함(다대일). 미지정 시리즈는 "기타"로 자동.
3. **시리즈 제목·순서** — (추천) 이번에는 코드 상수 유지, 카테고리 안 순서만 관리자에서. 시리즈 제목까지 DB로 옮기는 건 별도 작업.
4. **서고 표시** — (추천) 필터 칩: 전체 · 즐겨찾기 · [카테고리들(활성, 순서대로)]. 책이 하나뿐인 카테고리는 숨김 여부를 설정으로.

## 4. 관리자 화면 (최소 범위)
- 메뉴: 훈독 › **말씀 카테고리** (기존 `hoondok/rights` 옆).
- 목록: 이름 · 연결된 책 수 · 노출 여부 · 순서(위/아래 이동) · 수정.
- 등록·수정: 이름(필수, 20자), 노출 여부, 연결 데이터 소스 키(선택, 질문하기 가중 응답용), 소속 책 고르기(시리즈 목록 체크).
- 삭제: 소속 책은 "기타"로 돌아감(확인 한 번).
- 권한·감사: 기존 관리자 규칙과 같게(`viewer` 보기, `admin` 이상 쓰기, `X-Requested-With`, 감사 기록 `library_category.create/update/delete`).
- 선택 항목(설명, 색상 등)은 넣지 않음.

## 5. API 초안 (이름은 가안)
| 메서드 | 경로 | 용도 |
|-|-|-|
| GET | `/admin/hoondok/library-categories` | 목록(순서, 소속 시리즈 키) |
| POST | `/admin/hoondok/library-categories` | 등록 |
| PATCH | `/admin/hoondok/library-categories/{id}` | 이름·노출·순서·소속 시리즈·데이터 소스 키 |
| DELETE | `/admin/hoondok/library-categories/{id}` | 삭제(소속 → 기타) |
| GET | `/hoondok/library` (기존) | 응답 시리즈마다 `category_id`·카테고리 목록 추가(하위 호환) |

엔티티(가안): `library_categories(id, name, sort_order, is_visible, data_source_key nullable, created_at, updated_at)`, `library_category_series(category_id, series_key unique)`.

## 6. 확인 필요
- `[확인 필요]` 카테고리 이름·묶음 초안(예: 경전 = 천성경·평화경·참부모경 / 원리 = 원리강론·창조원리·통일사상요강 / 말씀선집 / 자서전 / 기념문집).
- `[확인 필요]` 질문하기 가중 응답에서 카테고리 → 데이터 소스 키를 하나로 볼지 여러 개로 볼지(경전 = M 하나, 원리 = L+Q 둘).
- `[확인 필요]` 즐겨찾기(책 단위)는 아직 API가 없음 — 시안의 별표는 기기 저장 흉내.
- PR #579 머지 후 PRD에 `SCR`/`API-HD`/`ENT-HD` 번호를 받아 반영.
