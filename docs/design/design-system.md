# 갈피 디자인 시스템 v1.0

**D안 Professional Workspace · Deep Teal · Dark · 기본 밀도**를 데스크톱의 기준으로 삼는다. 여러 프로젝트를 오가던 사람이 목록에서 작업 트리를 식별하고, 다음 갈피와 Git 상태를 읽고, 바로 에디터를 여는 순서에 맞춘다. 왼쪽 목록을 유지해 다른 프로젝트로 전환할 때도 현재 위치가 보인다.

![다크 테마의 프로젝트 목록과 선택한 모아 서점의 작업 대시보드](assets/reference/mvp-dark.png)

[정보 구조](information-architecture.md) · [화면 명세](screens.md) · [컴포넌트](components.md) · [상호작용](interactions.md) · [검증 절차](../architecture/testing.md)

## 적용 범위

- 이 문서가 토큰의 기준이다. 화면은 가상 데이터로 만든 설계 예시다. 시안과 명세가 다르면 아래 수치와 [요구사항](../requirements.md)을 우선한다. 구현 상태는 [로드맵](../progress.md)을 따른다.
- 새 사용자의 목표 기본 테마는 Dark다. Light도 같은 정보 구조와 밀도를 유지한다. [현재 최초 실행](../architecture/database.md)은 `system`을 저장한다. 테마 구현 시 신규 초기화 경로를 별도로 검토하고 기존 설정과 배포한 마이그레이션은 보존한다. 기존 사용자의 시스템 연동 선택도 유지한다.
- 색상·밀도 비교 도구는 시안 평가용이다. MVP에 색상 선택기, 밀도 메뉴, AI 진입점이나 프로젝트 고정을 추가하지 않는다.

<details>
<summary>같은 프로젝트를 Light에서 비교하기</summary>

![밝은 바탕의 같은 대시보드와 선택 표시](assets/reference/mvp-light.png)

</details>

## 색상과 상태

팔레트 원색 쌍을 의미 토큰에 매핑하고 컴포넌트는 역할을 참조한다. 예를 들어 Dark에서 `teal.300 → action → button.primary.fill` 순서로 결정한다. 색은 sRGB다.

| 원색 Dark / Light | 의미 | Dark | Light | 적용 |
|---|---|---|---|---|
| neutral.950 / neutral.50 | rail | #14171C | #F5F7F9 | 탐색·상태 표시줄 |
| neutral.900 / white | canvas | #191C21 | #FFFFFF | 본문 |
| neutral.850 / neutral.25 | surface | #1F232A | #F7F8FA | Git 요약 |
| neutral.800 / white | raised | #22272F | #FFFFFF | 메뉴·대화상자 |
| neutral.700 / neutral.150 | divider | #323841 | #DCE1E6 | 장식 구분선 |
| slate.400 / slate.550 | outline | #82909F | #74818D | 입력·체크박스 식별선 |
| ink.50 / ink.900 | text | #EDF1F7 | #212932 | 제목·본문 |
| slate.300 / slate.700 | muted | #A3AEBB | #555F68 | 경로·시각·완료 |
| teal.300 / teal.750 | action | #5EEAD4 | #00746B | 주 행동·선택·고정 |
| ink.950 / white | on-action | #0B1922 | #FFFFFF | 주 버튼 글자·아이콘 |
| sky.300 / sky.650 | focus | #79BFFF | #166FD4 | 키보드 초점 |
| amber.300 / amber.800 | warning | #F6BF76 | #864800 | 변경 수·주의 |
| blue.300 / blue.750 | info | #95BCFF | #1B599C | 미전송 수·안내 |
| red.300 / red.750 | danger | #FF9E99 | #AD3535 | 오류·파괴적 동작 |
| green.300 / green.800 | success | #83D69A | #246C40 | 성공 확인 |

| 컴포넌트 토큰 | 결합 규칙 |
|---|---|
| button.primary | action 바탕과 on-action 전경. 호버·누름은 각각 흰색(Dark) 또는 검정(Light)을 6%·12% 혼합 |
| button.secondary, input | canvas 위에 text와 outline. 오류는 danger 선과 설명을 함께 표시 |
| row.hover, row.pressed | 해당 면에 text를 5%·8% 혼합. 선택된 행의 제목은 모든 상태에서 text를 사용하고 action은 표시선과 아이콘에만 사용한다 |
| project.selected, note.pinned | Dark는 rail에 action 11%, Light는 canvas에 action 9% 혼합. 시작 쪽 action 선과 선택 또는 고정 상태 제공 |
| control.disabled | surface 위에 muted, 실행 차단과 사유 표시. 전체 투명도를 낮추지 않는다 |
| control.focus | 바깥쪽 focus 둘레선과 2px 바탕 간격. 좁은 행은 안쪽에 그려 잘림 방지 |
| git.changed, git.ahead | surface 위에 warning과 info를 각각 사용하고 아이콘·이름·수치를 병기 |

주 버튼의 기본 전경 대비는 Dark 12.07배, Light 5.66배다. 상대 휘도에 0.05를 더해 밝은 쪽을 어두운 쪽으로 나눈다. 일반 글자 4.5배, 의미 있는 아이콘·식별선·초점과 인접 면 3배 이상을 목표로 한다. 장식선으로 입력 영역을 구분하지 않는다. 혼합한 면은 실제 조합으로 다시 측정한다.

## 글자와 아이콘

기본 글꼴은 Pretendard Variable이다. 앱에 `pretendard@1.3.9`의 WOFF2와 [SIL Open Font License](../../apps/desktop/src/renderer/public/fonts/Pretendard-LICENSE.txt)를 포함한다. 실행 중 외부 글꼴을 요청하지 않는다(NFR-06). 경로·브랜치·해시는 SF Mono, Menlo, Consolas 순으로 찾고 해당 글꼴에 없는 한글은 Pretendard로 표시한다.

| 역할 | 크기 / 줄 높이(px) | 굵기 |
|---|---|---|
| 프로젝트 제목 | 24 / 32, 좁을 때 21 / 28 | 700 |
| 대화상자·첫 등록 제목 | 20 / 28, 작은 패널 18 / 26 | 600 |
| 섹션 | 16 / 24 | 600 |
| 본문·갈피 | 15 / 22.5 | 400, 고정 600 |
| 공통 버튼 | 14 / 20 | 600 |
| 대시보드 보조 정보 | 13 / 20 | 400 |
| 경로·브랜치 | 13 / 20 | 400 |

책갈피 실루엣과 Galpi 워드마크의 마지막 두 글자에 action을 쓴다. 상단 심벌 24px, 글자 23px, 사이 6px을 기준으로 한다. 트레이와 메뉴 막대는 글자를 빼고 16·20·24px 단색 실루엣을 밝고 어두운 시스템 바탕에서 확인한다. 배포용 아이콘은 별도 제작한다.

동작 아이콘은 로컬 SVG 16~18px, 획 1.5px, 둥근 끝을 기준으로 맞춘다. 버튼 영역은 최소 32×32px로 확보한다. 장식은 읽기 순서에서 빼고 아이콘 단독 버튼에는 동작 이름과 툴팁을 준다. 호버 전환은 120ms 이내로 하고 동작 줄이기 설정에서는 즉시 바꾼다.

대시보드 실행 버튼은 **에디터**와 **터미널**로 표기한다. 포인터를 올리거나 키보드로 초점을 옮기면 사용 가능한 기본 도구 이름을 툴팁에 표시한다. Esc로 툴팁을 닫아도 버튼에 있던 초점은 유지한다. 설정 확인 중이거나 실행 대상이 없을 때는 버튼 아래에 상태를 표시한다.

## 밀도와 창 크기

- 간격은 4·8·12·16·20·24·32·40px을 사용한다. 아이콘과 글자 사이는 8px, 행 안쪽은 12px, 섹션 사이는 24px부터 적용한다.
- 상단 54px, 상태 표시줄 35px, 프로젝트 행 61px, 일반 갈피 45px, 고정 갈피 51px, 커밋 38px이 기본값이다. 줄바꿈과 확대에 따라 늘린다.
- 컨트롤 모서리 6px, 대화상자 12px, 경계 1px, 초점 2px, 선택선 3px을 사용한다. 일반 구역은 면과 간격으로 구분하고 그림자는 떠 있는 메뉴와 대화상자에 한정한다.

| 콘텐츠 폭 | 배치와 확인 사항 |
|---|---|
| 1240px 권장, 1440px 확장 | 왼쪽 26%를 235~326px로 제한하고 나머지를 상세에 배분한다. 제목 옆에 실행 버튼을 둔다 |
| 960×640 기준 | 목록과 상세가 각각 스크롤된다. 950px 이하에서는 목록 27%, 최소 212px로 조정한다 |
| 770px 이하 | 목록 최소 178px. 보조 키 안내와 목록의 미전송 수를 접고 상세에서 제공한다. 실행 버튼과 긴 브랜치는 줄을 바꿀 수 있다 |
| 554px 이하 | 목록을 접고 빠른 전환과 추가 버튼을 남긴다. 상세와 팝업을 한 열로 읽는다 |

620×640은 긴 한글과 브랜치를 검증하는 크기다. 제품의 최소 창 크기는 실제 OS 창 장식과 확대 동작을 확인한 뒤 정한다. 상세에서 전체 경로를 확인할 수 있어야 하며 숨긴 정보에 키보드로도 접근할 수 있어야 한다.
