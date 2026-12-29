# 갈피 디자인 작업 기준

[디자인 시스템 v1.0](../docs/design/design-system.md)의 D안 Professional Workspace, Deep Teal, Dark, 기본 밀도를 사용한다. Light도 같은 흐름으로 확인한다. 색과 치수는 링크한 문서에서 관리한다.

1. [요구사항](../docs/requirements.md)과 [정보 구조](../docs/design/information-architecture.md)에서 해당 단계와 사용자의 다음 행동을 확인한다. MVP에서는 기본 작업 공간과 갈피 고정에 집중한다. 프로젝트 고정은 FR-05 도입 시 적용한다.
2. [화면 명세](../docs/design/screens.md)와 [컴포넌트](../docs/design/components.md)에서 첫 등록, 목록과 상세, 빠른 전환, 갈피 입력의 공통 패턴을 찾는다. 예시 데이터는 가상으로 구성한다.
3. [상호작용](../docs/design/interactions.md)과 [테스트 전략](../docs/architecture/testing.md)에 따라 긴 한글, 조회 실패, 키보드 복귀와 두 테마의 초점을 확인한다.
4. [디자인 스킬](../docs/harness/design-skills.md)의 제안은 기존 결정을 기준으로 평가한다. 구현 후 토큰과 컴포넌트 위치를 연결하고 변경 이유와 검증 근거를 해당 문서에 남긴다.

M1-3은 `apps/desktop/src/renderer/src/app/styles.css`에 Deep Teal 의미 토큰과 다크·라이트 팔레트를 적용하고, `pages/projects`에서 등록, 목록·검색과 Git 요약을 구성한다. 공유 버튼은 `shared/ui/Button.tsx`에 있다. 숨김 Electron 실제 UI 시나리오와 폭·테마 검사를 통과했다. 실제 OS의 한국어 IME와 보조 기술 검증은 남아 있다.

M2는 같은 `pages/projects`에서 `GitSummary`와 `Notes`를 조합한다. 갈피 고정에는 선택 면과 왼쪽 강조선, 상태 문구를 함께 쓰고 완료 항목은 체크 표시와 취소선으로 구별한다. 좁은 창에서는 긴 커밋 제목 아래에 식별자와 시각을 배치한다. [두 테마의 구현 화면](../docs/design/screens.md#m2-구현-화면)과 숨김 창의 초점·폭·대비 검사를 기준으로 삼는다.
