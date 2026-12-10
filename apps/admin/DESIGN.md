---
name: TrueWords 관리자
description: 당일 송출과 처리 대기를 먼저 읽는 운영 화면
colors:
  background: "#fcfcfa"
  foreground: "#192b29"
  primary: "#086653"
  card: "#ffffff"
  muted-foreground: "#51635e"
  border: "#d9e1dd"
  input: "#82958d"
  sidebar: "#f1f4f0"
typography:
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
  mobile-title:
    fontFamily: "Pretendard, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 700
    lineHeight: 1.24
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Pretendard, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.24
    letterSpacing: "-0.035em"
rounded:
  control: "0.55rem"
spacing:
  mobile-gutter: "1rem"
components:
  primary-action:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.card}"
    rounded: "{rounded.control}"
---

## Overview

운영자가 가장 먼저 판단할 것은 오늘 훈독이 송출될 수 있는지, 지금 처리할 일이 무엇인지다. 오늘 운영에서는 이 두 질문이 지표나 장기 추이보다 위에 온다. 로그인에 성공하면 이 화면에서 시작한다.

## Colors

기본 화면은 종이색 바탕과 짙은 녹색 글자를 쓴다. 메뉴를 담는 연한 녹색 영역은 작업 본문과 시각적으로 구분된다. 진한 청록색은 주요 조작과 선택에 쓴다. 실패·경고에는 원인과 상태명을 함께 표시한다.

## Typography

한글은 앱에 포함된 Pretendard를 사용한다. 페이지 제목은 모바일 26px, 넓은 화면 32px이다. 나란히 비교하는 수치는 고정 너비 숫자로 표시한다.

## Layout

날짜와 상태는 같은 행에서 읽고, 줄을 따라가면 작업 대상에 도달하도록 배치한다. 좁은 화면은 업무 우선순위대로 한 열에 놓는다. 계정과 권리는 기존 목록을 먼저 보고, 추가나 편집을 선택했을 때 입력란을 연다.

## Components

탐색의 현재 항목은 밝은 배경과 굵은 글자로 표시한다. 마우스로 행에 접근하거나 키보드로 포커스하면 즐겨찾기가 나타난다. 터치 화면에서는 별을 바로 누를 수 있다. 범주형 차트는 항목명과 수치를 함께 읽게 한다. 값이 실제로 0인 경우, 아직 받아 오지 못한 경우, 조회에 실패한 경우를 구분한다.
