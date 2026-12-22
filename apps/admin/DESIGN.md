---
name: TrueWords 관리자
description: 송출·검수 업무와 검색 품질 분석을 위한 관리자 디자인 기준
colors:
  background: "#FDFDFD"
  card: "#FFFFFF"
  foreground: "#0A0A0A"
  muted-foreground: "#6B6B6B"
  border: "#E5E5E5"
  input: "#8A8A8A"
  focus: "#737373"
  primary: "#171717"
  on-primary: "#FAFAFA"
  selected: "#F5F5F5"
  success: "#047857"
  success-soft: "#ECFDF5"
  warning: "#92400E"
  warning-soft: "#FFFBEB"
  destructive: "#C9000A"
  destructive-soft: "#FFF1F2"
typography:
  title:
    fontFamily: "Pretendard, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.24
    letterSpacing: "-0.035em"
  mobile-title:
    fontFamily: "Pretendard, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.24
  section:
    fontFamily: "Pretendard, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.5
  body:
    fontFamily: "Pretendard, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Pretendard, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.5
  caption:
    fontFamily: "Pretendard, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  control: "6px"
  panel: "8px"
spacing:
  inline: "4px"
  related: "8px"
  row: "12px"
  inset: "16px"
  section: "24px"
  page: "32px"
components:
  primary-action:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.control}"
  selected-item:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.control}"
  panel:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.panel}"
  page-header:
    textColor: "{colors.foreground}"
    typography: "{typography.title}"
  work-row:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    padding: "{spacing.row}"
  supporting-text:
    textColor: "{colors.muted-foreground}"
    typography: "{typography.caption}"
  status-success:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
  status-warning:
    backgroundColor: "{colors.warning-soft}"
    textColor: "{colors.warning}"
  status-danger:
    backgroundColor: "{colors.destructive-soft}"
    textColor: "{colors.destructive}"
---

## Overview

이 문서는 **TrueWords 관리자 디자인 기준**이다. 오늘 운영·편성·검수·검색 분석은 같은 탐색과 표면을 사용한다. 운영자가 어느 메뉴에 있는지, 처리할 대상과 다음 동작이 무엇인지 먼저 읽히게 한다. 구현된 값과 동작은 [관리자 테마](src/app/globals.css)와 [관리자 UI 명세](../../docs/specs/admin/ui-ux.md)에서 확인한다. 업무 우선순위와 권한 경계는 [제품 기준](PRODUCT.md)을 따른다.

운영자는 아침에 ‘오늘 훈독이 나가는가’, ‘무엇부터 처리할까’를 확인한다. 분석 담당자는 기간을 정하고 검색량이 달라진 날짜와 모드를 찾는다. 첫 화면에서는 날짜·상태·다음 행동이 붙어 있어야 하고, 분석 화면에서는 같은 수치를 그래프와 표로 대조할 수 있어야 한다.

### 브랜드 약속을 운영 업무에 옮기는 법

사용자에게 한 약속은 “오늘 한 장, 그 마음을 한 사람에게.”이다. 운영자가 하는 일은 그 한 장이 제때 열리고, 공개할 수 있는 글과 질문만 독자에게 닿도록 준비하는 것이다. 작업 화면의 문장은 대상·현재 상태·다음 동작을 말한다. 예를 들어 ‘오늘 글 없음’ 옆에 ‘원고 선택’을 둔다. 독자의 정성·관계·복귀를 순위나 연속 기록으로 표현하지 않는다. ‘7일 중 미편성 2일’은 편집자가 고칠 수 있는 송출 상태로 표시한다.

### 화면에 들어오면 보여야 할 것

PC에서는 228px 왼쪽 메뉴의 첫 항목에 오늘 운영을 둔다. 훈독 운영, 검색·답변 품질, 챗봇·자료 관리, 시스템 관리의 네 그룹으로 업무를 찾는다. ⌘K 또는 Ctrl+K에서 예전 메뉴명으로도 찾을 수 있다. 사용자 웹으로 이동하거나 로그아웃하려면 상단 계정 메뉴를 연다. 상단에는 현재 경로와 계정 메뉴를 둔다. 현재 항목은 옅은 회색 면, 진한 글자, 접근성 속성으로 표시한다. 모바일에서는 메뉴 버튼이 같은 탐색을 열고, 목적지를 선택하거나 Esc로 닫으면 본문 또는 메뉴 버튼으로 포커스를 돌려준다.

오늘 운영에서는 업무 날짜 다음에 송출 점검과 처리 대기를 배치한다. 참여 지표는 처리할 일을 확인한 뒤 읽는다. AI 훈독은 선택일과 해당 원고를 함께 보고 편성한다. 추천 질문 화면은 검수 목록과 상태 필터가 먼저 보이며 노출 순서 설정은 별도로 연다. 브랜드의 차분한 어조는 오류·권리·공개 문구에서 이어간다.

## Colors

| 역할        | 적용 기준                                                                                                                            | 예                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| 표면        | 흰색에 가까운 회색 바탕에 흰 작업 면을 둔다. 같은 그룹의 행은 한 표면에서 옅은 선으로 구분한다.                                      | 목록 한 개, 차트 패널 한 개                  |
| 주요 실행   | 현재 작업을 끝내거나 다음 단계로 보내는 버튼에 차콜색을 쓴다. 한 작업 영역에 하나를 기본으로 한다.                                   | 편성 달력의 ‘빈 날 채우기’, 수정 폼의 ‘저장’ |
| 현재 선택   | 선택한 값은 옅은 배경과 글자 굵기, 탭은 밑줄로 구분한다. 유형에 맞게 선택 상태를 보조기술에 전달한다.                                | 선택된 경전, ‘보관함’ 탭                     |
| 작업 상태   | 성공·주의·실패·정보·중립을 상태명과 함께 표시한다. 조치할 실패와 경고가 정상 상태보다 먼저 읽히게 한다.                              | ‘생성 실패 2건’, ‘편성 대기’                 |
| 데이터 계열 | 모드 식별자마다 색을 고정한다. 기간이나 순위가 바뀌어도 ‘표준’은 같은 색이다. 범례에는 모드명을 쓰고 원자료 표에는 실제 건수를 둔다. | 날짜별 응답 모드 분포                        |

기본 실행색 `#171717`는 흰 작업 면에서 실행 동작을 찾을 때, 옅은 선택면 `#F5F5F5`는 현재 위치나 필터를 읽을 때 쓴다. 배지는 준비됨에 녹색, 미편성에 황토색을 쓰고, 실제 오류는 오류 문구와 적색으로 표시한다. 같은 동작·상태는 편성·검수·설정에서 같은 토큰을 사용한다. 일반 텍스트 대비는 4.5:1 이상, 의미 전달에 필요한 입력 윤곽·아이콘·포커스 표시는 인접 표면과 3:1 이상을 확인한다. 패널 구분선은 `border`, 값을 입력할 수 있음을 알리는 윤곽은 `input`, 키보드 강조선은 `focus`를 쓴다.

## Typography

- 페이지 제목·업무명·입력·숫자·상태는 Pretendard를 쓴다. 페이지 제목은 PC 30px, 모바일 24px다. 18px 섹션 제목, 14px 표·컨트롤 라벨, 16px 설명 본문을 기본으로 한다. 12px는 단위·날짜 등 보조 정보에 사용한다.
- 같은 수준의 제목은 의미와 시각적 크기를 맞춘다. 한 페이지에 하나의 `h1`을 두고, 도구 모음은 제목 아래 또는 오른쪽에 둔다.
- 숫자 비교에는 고정 너비 숫자를 사용한다. 금액·건수·비율 열은 오른쪽, 이름·질문·문서명은 왼쪽에 맞춘다. %, 건, ms와 시간대는 해석할 위치에 표시한다.

## Layout

| 화면 유형 | PC에서 먼저 읽는 순서                                             | 모바일에서 보존할 것                                                                                              |
| --------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 오늘 운영 | 업무 날짜 → 오늘 송출과 처리 대기 → 7일 편성과 오늘 지표          | 송출 누락·대기 건과 목적지. 주간 편성은 날짜와 조치를 같은 행에 둔다.                                             |
| 목록·원장 | 제목과 주요 동작 → 필터 → 결과 건수와 목록 → 페이지 이동          | 대상명·상태·행동을 먼저 보이고 추가 속성은 보조 줄로 보낸다. 동등한 수치 비교가 핵심인 표는 표 안에서 스크롤한다. |
| 작성·편집 | 대상명과 상태 → 자주 쓰는 입력 → 세부 설정 → 저장·게시            | 입력 레이블, 오류와 고칠 필드, 저장 경로. 접힌 부분에 오류가 있으면 열고 해당 필드로 이동한다.                    |
| 검색 분석 | 기간·시간대 → 요약 지표 → 날짜별 검색량과 모드 분포 → 질문별 상세 | 같은 기간과 선택이 차트·표에 이어진다. 차트는 한 열로 쌓고 원자료 표를 터치로 연다.                               |

대형 화면에서도 메뉴와 본문의 시작선은 32px 간격을 지킨다. 중간 폭에서는 24px, 모바일에서는 16px로 줄인다. 목록과 운영 화면은 최대 80rem, 작성 화면은 최대 42rem에서 왼쪽으로 정렬한다.

요소 안은 4·8px, 같은 행의 간격은 12px, 패널 안은 16px, 섹션 사이는 24·32px를 기본값으로 쓴다. 좁은 화면의 좌우 여백은 16px에서 시작한다. 키보드로 메뉴를 건너뛰어 본문에 진입할 수 있어야 한다. 로그인·작업 화면·포털 대화상자는 같은 토큰을 사용한다.

## Elevation & Depth

본문에는 표면의 밝기와 1px 구분선을 우선한다. 메뉴 팝오버와 대화상자는 배경과 분리되는 그림자를 쓴다. 목록의 모든 행을 개별 카드로 감싸면 어느 카드에서 같은 열을 비교해야 하는지 흐려진다. 차트는 제목·기간·범례·그림·원자료 표가 함께 바뀌는 범위를 하나의 패널로 묶는다.

## Shapes

버튼·필드·선택 컨트롤의 기준 반경은 6px, 그룹을 담는 패널은 8px다. 둥근 상태 배지는 짧은 상태를 읽는 데 쓴다. PC의 조밀한 도구 버튼은 32px 높이에서 시작하고 모바일 주요 입력·버튼·아이콘 행동은 44×44px 이상을 확보한다. 작은 아이콘과 스위치 트랙은 누를 수 있는 영역 안에 둔다.

## Components

**기존에 사용할 부품.** [페이지 헤더](src/components/admin-page-header.tsx)는 제목·설명·주요 동작의 정렬과 줄바꿈을 맡는다. [Button 및 링크용 buttonVariants](src/components/ui/button.tsx), [Table](src/components/ui/table.tsx), [StatusBadge](src/components/status-badge.tsx), [MetricStrip](src/components/metric-strip.tsx), [QueryErrorNotice](src/components/query-error-notice.tsx), [Dialog](src/components/ui/dialog.tsx)를 먼저 확인한다. 업무 규칙과 조회 상태는 각 기능이 소유한다.

| 공통 패턴               | 디자이너·개발자가 함께 정할 구성                                                                                                                 | 첫 적용 대상                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| 페이지 헤더             | 제목·선택적 설명·현재 작업. PC에서는 작업을 오른쪽에 맞추고, 모바일에서는 제목 아래 같은 그룹으로 이동한다.                                      | 챗봇·감사 로그·훈독 콘텐츠        |
| 목록 도구와 페이지 이동 | 조건을 고르는 필터, 다른 화면으로 가는 탭, 데이터를 바꾸는 버튼을 구분한다. 첫 페이지·마지막 페이지·0건의 동작과 읽을 수 있는 버튼명을 통일한다. | 질문 탐색·챗봇·자료 작업 목록     |
| 업무 행과 상태          | 대상명·보조 설명·상태 또는 수치·행동을 같은 순서로 읽는다. 상세 이동은 링크, 값 변경은 버튼이다. 상태 전환에는 글자로 현재 값을 표시한다.        | 송출 점검·처리 대기·계정 목록     |
| 분석 패널               | 제목·기간·단위·범례·그림 영역·‘표로 보기’를 한 부품으로 묶는다. 그래프와 표는 같은 데이터로 계산하고 전환 후 키보드 포커스를 보존한다.           | 검색 분석의 일별 검색량·모드 분포 |

두 분석 그래프는 [분석 패널](src/features/analytics/components/series-panel.tsx)을 공유한다. 추천 질문 검수는 같은 상세 내용을 PC의 옆 패널과 모바일 전체 화면에서 보여 준다. 추천 질문의 필터와 정렬은 복원할 수 있게 하고, 이 검수 화면의 검색어는 URL에 싣지 않는다. 같은 목적이 반복되는 곳부터 공통화하고 조회·편집 로직은 호출 화면에 남긴다.

**상태 예시.** 조회 중에는 목록이나 차트의 자리를 확보한다. 조회 성공 후 0건이면 적용된 조건과 필터 해제 경로를 보여주고, 조회 실패면 오류 문구와 다시 시도 동작을 둔다. 수정 권한이 없는 계정은 권한 안내를 읽을 수 있어야 한다. 상태 배지는 [기존 상태 톤](src/components/status-badge.tsx)을 사용한다.

### 차트와 데이터

- 검색 분석은 협회 통계에서 사용한 **Apache ECharts 6.1.0**을 쓴다. 막대·축·툴팁·SVG 렌더러를 화면에서 지연 로드한다. 모듈을 불러오지 못하면 같은 자료를 표로 제공한다.
- 검색량은 기간 변화, 모드별 누적 막대는 일별 구성, 피드백의 직접 라벨 막대는 범주 간 건수 비교에 쓴다. 당일 송출이나 미처리 건을 눌러 조치하는 영역은 행이 적합하다.
- 나란한 차트는 동일한 그림 영역 높이와 날짜 축 기준선을 사용한다. 범례가 줄바꿈되어도 그림의 기준선이 유지되어야 한다. 로딩 예약 높이와 실제 높이를 맞춘다. 상세 수치는 마우스 툴팁·색에만 의존하지 않고 원자료 표로도 읽을 수 있게 한다.
- 범위·시간대·단위·집계 원본을 함께 확인한다. 검색의 UTC 일자와 송출의 한국 업무일을 구분한다. 검색량과 응답 모드 건수는 서로 다른 집계이며, 각 그래프와 그 원자료 표의 합계를 맞춘다. 조회 실패·미집계·확인된 0건에는 서로 다른 표시를 쓴다. 날짜가 빠진 응답의 의미는 API와 확인한 뒤 축에 반영한다.

## Do's and Don'ts

화면 리뷰는 ‘오늘 송출 누락을 찾아 편성으로 이동’, ‘검색량이 달라진 날짜의 실제 건수 확인’, ‘기존 계정을 찾은 뒤 등록 창 열기’처럼 끝이 있는 업무로 진행한다. PC 1440px와 모바일 390px에서 같은 업무를 수행하고, 좁은 320px와 중간 폭에서도 포커스·오버플로·컨트롤 줄바꿈을 확인한다.

수용 기준은 선택과 실행을 구분할 수 있는지, 같은 필터·상태가 같은 모습인지, 키보드와 터치로 같은 수치와 조치에 도달하는지다. 로그인·권한 거부·오류 복구도 적용 대상이다. 사용자 웹과의 소유권, 권한 판정, 배포 절차는 기존 앱 경계를 따른다.

웹 갤러리와 GitHub의 DESIGN.md는 VoltAgent가 정리한 참고 자료다. 운영 목록에서는 IBM Carbon의 표 도구와 행 정렬, 달력에서는 Cal.com 예시의 날짜 선택과 상세 연결을 응용한다. 브랜드의 홍보 페이지용 대제목이나 포스터 배치는 관리자 규칙에 포함하지 않는다. [참고 갤러리](https://getdesign.md/) · [참고 저장소](https://github.com/VoltAgent/awesome-design-md/tree/7bbe41f49bf73c902d5825b4374976c3be3f3f62/design-md) · [IBM Carbon 표](https://carbondesignsystem.com/components/data-table/usage/)

반복 행의 슬롯과 밀도는 토스의 ListRow, 상태별 색과 버튼의 변형은 당근의 역할 토큰을 참고했다. 공통화한 부품은 관리자 앱에 둔다. [TDS ListRow](https://tossmini-docs.toss.im/tds-mobile/components/ListRow/list-row-overview/) · [SEED Color Roles](https://seed-design.io/foundations/color/color-role) · [SEED Action Button](https://seed-design.io/components/action-button)
