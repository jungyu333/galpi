# 갈피 개발 로드맵

**현재 단계는 개발 준비다.** 1단계의 제품 요구사항과 핵심 아키텍처를 정리했다. 개발용 하네스의 공통 지침, 역할 7개와 스킬 10개를 구성하고 [작업 유형별 절차](../AGENTS.md#coordinate-work)를 연결했다. [세션 저장과 복원 절차](harness/sessions.md)와 세션·계획·ADR·검증 결과 양식을 마련했다. [Context7 MCP](harness/context7.md)와 [GitHub 이슈·PR 템플릿](harness/github.md)을 추가하고 분류 체계를 등록했다. **Phase 9 전체 통합 검증을 진행 중이다.** 검증 항목과 환경별 판정은 [통합 검증 절차](harness/integration-testing.md)를 따른다. GitHub 작업은 `gh`로 수행하고 양식과 결과를 대조한다. macOS에서 회귀 검사 27건과 세션 복원, Context7 조회, 격리 리뷰를 확인했다. [실행 결과와 남은 검증](harness/integration-testing.md#macos-검증-결과)을 기준으로 후속 작업을 판단한다. 앱 초기화는 하네스 통합 검증 이후에 진행한다. 기능별 완료 여부는 [요구사항](requirements.md)에서 관리한다.

[새 PC 준비](development/setup.md) 후 [PC 간 복원 절차](harness/cross-device.md)를 따라 공유된 작업을 찾을 수 있다. 다른 PC에만 남은 변경과 개인 세션 기록은 자동으로 전송되지 않는다. 개발 하네스는 [수동 점검과 격리 회귀 검사](harness/hooks.md)를 사용한다. 프로젝트 훅은 자동으로 실행되지 않는다.

## 개발 순서

| 단계 | 목표 | 확인할 결과 |
|---|---|---|
| 기반 구축 | 개발 절차와 실행 환경 마련 | [Codex 하네스](harness/overview.md) 검증 후 빈 메인 창, 로컬 DB, Windows·macOS 자동 테스트 구성 |
| 1단계 P1 | 프로젝트 전환 | 작업 트리 등록 → Git 상태와 갈피 확인 → 단축키로 에디터·터미널 열기 |
| 1단계 P2 | 배포와 운영 | 두 OS에서 직접 사용한 후 설치, 업데이트, 오류 보고, 백업과 복원 검증 |
| 2단계 | 하네스 관리 | Claude Code와 Codex 설정 비교, 버전 저장, 여러 프로젝트에 적용 |
| 3단계 | 선택적 AI 지원 | 프로젝트별 동의에 따른 작업 요약과 응답 대기 상태 확인 |
| 4단계 | 워크플로우 구성과 시험 | 단계·권한·조건 편집과 격리된 사본에서의 훅 시험 |
| 5단계 | 연동 확장 | CI·PR 알림, 추가 AI 도구, 개인 프로젝트의 모바일 조회 검토 |

## 설계 자료

- [프로젝트 개요](context.md)와 [초기 기술 선택](adr/0001-foundation.md)
- [앱 구조](architecture/overview.md)와 [로컬 데이터 모델 및 복구 정책](architecture/database.md)
- [테스트 계층과 격리](architecture/testing.md)

## 구현 단계별 검토 사항

- **개발 준비** — Codex의 역할별 모델, 스킬, 외부 도구 지원 범위를 검증한다.
- **P1** — 화면 설계, 키보드 조작, 접근성, 다국어 범위, 기본 단축키, 지원 에디터와 터미널을 정한다. WSL 내부 경로에는 미지원 안내를 제공한다.
- **P2** — Windows 서명 및 업데이트 조건, macOS 서명·공증, 오류 수집 서비스를 확인한다. [Electron 서명 문서](https://www.electronjs.org/docs/latest/tutorial/code-signing), [electron-builder 업데이트 문서](https://www.electron.build/docs/features/auto-update), [Apple Developer ID](https://developer.apple.com/support/developer-id)를 기준으로 배포 조건을 검토한다.
- **2단계** — 두 코딩 도구의 대화 기록 형식, 이어 열기 명령, 훅·서브에이전트·스킬의 차이를 공식 문서와 실제 실행으로 확인한다.
