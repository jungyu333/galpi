# 갈피 개발용 Codex 하네스 설계

2026-12-26 설계를 바탕으로 개발 절차와 검증 결과를 기록한다. 실행 지침과 워크플로우는 [AGENTS.md](../../AGENTS.md#coordinate-work)에서 찾을 수 있다. 제품의 하네스 관리 기능(FR-70 이후)과 구분한다.

## 작업과 승인

사용자는 장기 메인 세션 하나에서 소통한다. 메인은 계획과 조율, 간단한 작업을 맡고 복잡한 작업은 역할별 독립 세션에 분배한다. 한 기능 안에서 파일 소유권이 겹치지 않는 일만 병렬로 처리한다. 메인이 직접 역할을 호출하며 중첩 실행을 전제로 하지 않는다.

- 사용자가 계획을 승인하면 범위 안에서 브랜치, 구현, 검증, 수정, 커밋, Push, PR을 진행한다. 병합과 배포는 별도 승인을 받는다.
- 요구사항 충돌, 주요 구조·의존성 변경, 데이터 손실 위험, 강제 Push, 핵심 하네스 규칙과 MCP 변경은 먼저 판단을 요청한다.
- 계획만 요청하거나 리뷰만 요청한 경우 범위를 확장하지 않는다. 작업 지침은 실행 환경의 권한을 대체하지 않는다.

## 역할 및 모델 배정안

2026-12-27 Windows의 Codex 0.180.0에서 CLI와 PyCharm 실행 기록이 아래 배정과 일치했다. 새 IDE 세션에서 공통 지침 적용, 역할 7개 직접 호출, 동시 실행 3개 제한, 스킬 10개의 인식과 읽기 전용 절차를 확인했다. 이 검증은 macOS와 실제 쓰기 작업을 포함하지 않았다. 개인 인증 정보, 세션 기록, 임시 계획과 검증 보고서는 공개 저장소에서 제외한다.

| 역할 | 권장 모델 | 추론 | 책임 |
|---|---|---|---|
| Main | GPT-6.3 Astra | Medium | 승인 관리, 조율, 결과 확인 |
| Planner | GPT-6.3 Astra | High | 수용 기준과 영향 범위 분석 |
| Architect | GPT-6.3 Astra | High | 설계와 기술 판단 |
| Developer | GPT-6.2 Sol | Medium | 구현, 수정, 리팩토링 |
| Tester | GPT-6.2 Sol | High | 요구사항 기반 독립 테스트 |
| Reviewer | GPT-6.3 Astra | High | 읽기 중심의 독립 리뷰 |
| Explorer | GPT-6 Luna | Medium | 코드 및 관련 자료 조사 |
| Documenter | GPT-6 Luna | Medium | 문서, 변경 요약, PR 초안 |

## 반복 작업과 맥락

AGENTS.md에는 공통 원칙, .codex/agents에는 역할, .agents/skills에는 수행 절차, docs/workflows에는 작업 순서와 승인 조건을 영어로 둔다. 자연어 요청에 맞춰 워크플로우를 고르며 사용자가 개별 스킬을 지정할 수 있다.

| 워크플로우 | 적용 기준 |
|---|---|
| feature | 계획 승인 후 수용 기준에 맞춰 구현하고 검증한다 |
| bugfix | 재현과 회귀 테스트를 먼저 작성한다 |
| refactor | 기존 동작 보존을 확인한다 |
| docs | 관련 내용과 링크의 일관성을 확인한다 |
| review | 지적 사항과 근거만 보고한다 |
| chore | 환경이나 의존성 변경 후 실행 및 빌드를 확인한다 |

핵심 스킬 10개는 plan-task, implement-feature, fix-bug, write-tests, review-code, verify-changes, commit-changes, create-pr, update-docs, save-context다. release는 P2에서 검토한다.

상태는 PLANNED → IN_PROGRESS → IMPLEMENTED → VERIFIED → IN_REVIEW → DONE으로 구분한다. 진행 불가 시 BLOCKED로 표시한다. PR 전 로컬 검증과 PR 후 양 OS CI를 구별하며 CI 대기 중에는 전체 검증 완료로 보고하지 않는다. 사용자 승인과 병합까지 완료해야 DONE이다.

계획 승인, 주요 단계 완료, 미해결 오류, 중단, PR 생성, 완료 시 체크포인트를 갱신한다. Git에서 제외할 .local/sessions/current.md에 작업, 브랜치, Issue/PR, 승인 범위, 변경, 검증, 미결과 다음 작업을 남긴다. 완료 기록은 archive에 보관한다. 계획과 보고는 .local/plans 및 .local/reports로 분리한다. 기기 간 공유할 결정은 docs에 남긴다.

재개 시 [세션 저장과 복원 절차 및 양식](sessions.md)에 따라 기록과 실제 Git, Issue, PR 상태를 대조한다. 맥락 누적으로 판단이 흔들리거나 주요 단계가 바뀌면 인수인계와 다음 요청 문구를 준비하고 세션 전환을 권한다.

2026-12-27 Windows에서 임시 Git 저장소와 가상 기록으로 세션 시나리오 10건과 양식·문서 검사 5건을 통과했다. PR·CI 상태와 원격 접근 실패는 모의 입력으로 확인했다. 별도로 이전 대화를 상속하지 않은 새 세션에서 실제 브랜치, 미커밋 변경, 이슈 상태, 승인 범위와 남은 검증을 복원했다. macOS와 자동 복원 훅은 시험하지 않았다.

## 검증과 복구

- 선택적 TDD를 적용한다. 업무 규칙, Git 파싱, DB와 마이그레이션, IPC 검증, 버그 수정은 실패를 먼저 확인한다. UI와 초기 설정은 구현 뒤 검증할 수 있다.
- Vitest, React Testing Library, 임시 DB·저장소로 시작하고 사용자 흐름이 생기면 Playwright를 추가한다. 테스트는 구현 가까이에 두고 통합 및 E2E는 앱의 tests에서 관리한다.
- 수용 기준을 우선한다. 커버리지 참고 목표는 핵심 로직·Git 분석·유틸리티 90%, DB·IPC 85%, UI 70%다. 추세를 관찰하되 초기에는 수치만으로 CI를 차단하지 않는다.
- Reviewer는 코드를 직접 고치지 않는다. [Codex 서브에이전트](https://developers.openai.com/codex/subagents/)는 부모 권한을 상속하므로 일반 변경은 기존 역할 지침을 유지하고, [중요 변경](../workflows/review.md)은 별도 읽기 전용 세션에서 검토한다. 구조·DB 변경은 Architect, 회귀 검증은 Tester를 추가한다. 사소한 문서는 Main이 확인할 수 있다. Critical과 Major 미해결 시 병합을 막고 Minor, Suggestion, Nitpick은 검토 결과와 미반영 이유를 남긴다.
- 리뷰 수정과 재검토는 최대 3회다. 오류 복구는 원인 분석 → 다른 접근 → 상위 모델 또는 독립 분석 순이다. 해결되지 않으면 시도, 영향, 선택지를 보고하고 독립 작업은 계속한다.
- 검사 우회, 근거 없는 기대값 변경, 테스트 삭제·비활성화, 사용자 변경 덮어쓰기, 미실행 검사의 성공 보고를 금지한다.
- 완료 전에 관련 수용 기준, 린트·포맷·타입, 테스트, 양 OS 빌드, 리뷰, 문서와 인수인계를 확인한다. UI는 실제 화면, DB는 데이터 보존, 성능 변경은 전후 측정 결과를 남긴다.

## Git과 자동화

GitHub Flow와 Conventional Commits를 사용한다. Issue 번호를 포함한 작업 브랜치에서 PR을 만들고 승인 후 Squash Merge한다. 사소한 문서 수정은 Issue를 생략할 수 있다.

- Issue 유형은 Feature, Bug Report, Refactor, Chore, Documentation이다. 목적, 관련 요구사항, 범위, 수용 기준, 테스트, 의존 작업과 완료 조건은 [Issue 양식과 분류 운영](github.md)을 따른다.
- PR은 요약, 관련 Issue 및 FR/NFR, 변경, 검사별 실제 결과, 리뷰 결과, 화면 자료, 위험과 체크리스트를 포함한다. [PR 템플릿](../../.github/pull_request_template.md)은 아직 실행하지 않은 검사를 PASS로 표시하지 않는다.
- Labels는 유형·우선순위·영역·OS·상태로 분류한다. [라벨 정의](../../.github/labels.json)와 [마일스톤 정의](../../.github/milestones.json)는 GitHub 등록 기준이다. Milestones는 Foundation, Phase 1A, Phase 1B, Phase 2~5로 두고 마감일은 지정하지 않는다.
- Codex Hooks는 [운영 및 검증 절차](hooks.md)에 따라 지원 이벤트를 확인하고 쓴다. SessionStart와 압축 이벤트는 맥락을 안내한다. PreCompact는 저장하지 않는다. 확인된 PreToolUse 도구 호출에서만 거부를 차단으로 기록한다. main 직접 Push, 배포된 SQL 수정, 민감정보 등록은 격리 저장소에서 시험한다.
- 앱 초기화 후 TypeScript strict, ESLint, Prettier, EditorConfig를 적용한다. Husky와 lint-staged로 커밋 전 변경 파일 검사, 커밋 메시지 형식 검사, Push 전 타입과 관련 테스트를 연결한다. GitHub Actions에서 Windows와 macOS 검증을 수행한다.
- MCP는 [Context7 운영 기준](context7.md)에 따라 필요할 때 공개 라이브러리 문서를 조회하는 데 사용하고, GitHub 작업에는 `gh`를 쓴다. 개인 인증 정보는 Git에 저장하지 않는다. 외부 문서 질의에 업무 코드, 사용자 요청, 개인 경로와 민감 정보를 전달하지 않는다. 개발 에이전트 도구의 통신은 갈피 앱의 NFR-06 범위와 구분한다.

## 구축 및 버전 관리

환경을 바꾸거나 신뢰 경고가 나타나면 [실행 환경 문제 해결](troubleshooting.md)을 먼저 확인한다. 동일한 저장소에서도 CLI와 IDE가 읽는 설정과 실행 기록은 다를 수 있다.

1. 문서와 개발 환경을 확인하고 Codex 모델, 서브에이전트, Hooks, MCP 지원 범위를 검증한다.
2. 공통 규칙, 설정, 역할별 에이전트 7개, 스킬 10개, 워크플로우 6개를 구성한다.
3. 진행 기록과 세션 복원 절차, 계획·ADR·검증 결과 템플릿을 마련한다. [다른 PC에서 작업을 재개](cross-device.md)할 때는 공유된 커밋과 이슈·PR을 대조한다.
4. Hooks, Context7, gh, GitHub 템플릿과 분류 체계를 연결한다. Context7의 설정·실제 호출·정보 경계 검증 결과는 각각 기록한다.
5. [통합 검증 절차](integration-testing.md)에 따라 계획 승인, 리뷰 전용 요청, 스킬 선택, 역할 호출, 오류 복구, 권한 제한, 맥락 복원, GitHub 작성 화면을 환경별로 시험한다. 먼저 현재 기록과 GitHub를 읽기 전용으로 대조하고 계획 전용·리뷰 전용 요청에서는 체크포인트를 쓰지 않는다. 설정이 등록된 결과와 실제 세션 동작을 구분하고 미실행 환경을 표시한다.
6. 사용자 검토와 병합 후 첫 버전 harness-v0.1.0을 확정하고 앱 뼈대로 넘어간다.

각 단계 검증 후 다음 단계로 진행한다. 앱 배포 태그와 하네스 태그를 분리한다. 비호환 변경은 Major, 기능 추가는 Minor, 지침 수정은 Patch로 기록한다. AI는 개선 후보와 근거를 제안하고 승인받은 변경만 별도 PR에서 전후 검증한다. 변경 이력과 복구 가능한 버전을 남긴다.
