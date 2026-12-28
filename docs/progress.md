# 갈피 개발 로드맵

**현재는 기본 창과 최초 실행 데이터(FR-14)까지 구현했다.** Electron, React, TypeScript, 로컬 SQLite와 Windows·macOS 자동 검증을 구성했다. 재실행해도 기존 프로필·기본 작업 공간·설정을 보존한다. 다음은 첫 등록과 목록 시안을 비교한 뒤 기본 작업 공간에 프로젝트를 하나씩 등록하는 일이다. [개발 환경 준비](development/setup.md)에서 실행 및 데이터 복구 방법을 확인할 수 있다. 기능별 완료 여부는 [요구사항](requirements.md)에서 관리한다.

개발용 하네스는 [작업 유형별 절차](../AGENTS.md#coordinate-work), [세션 복원](harness/sessions.md), [Context7](harness/context7.md), [GitHub 작업 양식](harness/github.md)을 사용한다. Phase 9에서 확인한 범위와 남은 항목은 [macOS 검증 결과](harness/integration-testing.md#macos-검증-결과)에 기록했다.

[새 PC 준비](development/setup.md) 후 [PC 간 복원 절차](harness/cross-device.md)를 따라 공유된 작업을 찾을 수 있다. 다른 PC에만 남은 변경과 개인 세션 기록은 자동으로 전송되지 않는다. 개발 하네스는 [수동 점검과 격리 회귀 검사](harness/hooks.md)를 사용한다. 프로젝트 훅은 자동으로 실행되지 않는다.

## 개발 순서

| 단계 | 목표 | 확인할 결과 |
|---|---|---|
| 기반 구축 | 개발 절차와 실행 환경 마련 | 기본 창, 로컬 DB, 기본 프로필·작업 공간, Windows·macOS 자동 검증 |
| 1단계 P1 | 프로젝트 전환 | 작업 트리 등록 → Git 상태와 갈피 확인 → 단축키로 에디터·터미널 열기 |
| 1단계 P2 | 배포와 운영 | 두 OS에서 직접 사용한 후 설치, 업데이트, 오류 보고, 백업과 복원 검증 |
| 2단계 | 하네스 관리 | Claude Code와 Codex 설정 비교, 버전 저장, 여러 프로젝트에 적용 |
| 3단계 | 선택적 AI 지원 | 프로젝트별 동의에 따른 작업 요약과 응답 대기 상태 확인 |
| 4단계 | 워크플로우 구성과 시험 | 단계·권한·조건 편집과 격리된 사본에서의 훅 시험 |
| 5단계 | 연동 확장 | CI·PR 알림, 추가 AI 도구, 개인 프로젝트의 모바일 조회 검토 |

## P1에서 먼저 검증할 흐름

M1~M4는 개인 실사용 버전을 만드는 순서다. [요구사항의 범위표](requirements.md#6-만드는-순서)에서 각 단계에 포함되는 기능과 후속 작업을 구분한다.

| 순서 | 사용자가 할 수 있어야 하는 일 |
|---|---|
| M1 등록과 Git 상태 | 기본 공간에 작업 트리를 등록하고 재실행 후 목록에서 검색한다. 한 곳의 조회가 늦어도 다른 결과를 확인한다. |
| M2 갈피와 대시보드 | 다음 행동을 한 줄로 남기고 앱을 다시 열어 갈피와 최근 커밋을 확인한다. |
| M3 에디터와 터미널 | 선택한 작업 트리에서 기본 도구를 실행한다. 실패하면 원인을 확인하고 설정으로 이동한다. |
| M4 빠른 전환 | 다른 앱에서 단축키로 갈피를 남기고, 다음 날 키보드로 프로젝트를 찾아 작업을 재개한다. |

**M1 화면 구현 전**에 [디자인 시스템](../.interface-design/system.md)과 [디자인 스킬 사용법](harness/design-skills.md)을 기준으로 첫 등록 화면과 목록 배치 시안을 비교한다. 같은 한글 예시와 긴 브랜치 이름을 써서 빈 목록, 조회 지연·실패, 좁은 창, 등록 취소 후 포커스 복귀를 확인한다. 밝은 화면과 어두운 화면에서 선택과 포커스를 구분하고, 채택한 공통 규칙을 디자인 시스템에 기록한다. 프로젝트 고정 표시는 FR-05를 도입할 때 적용한다.

M4 뒤에는 두 OS에서 [작업 재개 실험](architecture/testing.md#작업-재개-실험)을 진행한다. 그 결과를 바탕으로 삭제·복원 등 남은 P1을 완성하고, P2에서 설치와 운영을 검증한다.

## 설계 자료

- [프로젝트 개요](context.md)와 [초기 기술 선택](adr/0001-foundation.md)
- [앱 구조](architecture/overview.md)와 [로컬 데이터 모델 및 복구 정책](architecture/database.md)
- [테스트 계층과 격리](architecture/testing.md)

## 구현 단계별 검토 사항

- **개발 준비** — Codex의 역할별 모델, 스킬, 외부 도구 지원 범위를 검증한다.
- **P1** — 화면 설계, 키보드 조작, 접근성, 다국어 범위, 기본 단축키, 지원 에디터와 터미널을 정한다. WSL 내부 경로에는 미지원 안내를 제공한다.
- **P2** — Windows 서명 및 업데이트 조건, macOS 서명·공증, 오류 수집 서비스를 확인한다. [Electron 서명 문서](https://www.electronjs.org/docs/latest/tutorial/code-signing), [electron-builder 업데이트 문서](https://www.electron.build/docs/features/auto-update), [Apple Developer ID](https://developer.apple.com/support/developer-id)를 기준으로 배포 조건을 검토한다.
- **2단계** — 두 코딩 도구의 대화 기록 형식, 이어 열기 명령, 훅·서브에이전트·스킬의 차이를 공식 문서와 실제 실행으로 확인한다.
