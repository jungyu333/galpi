# 새 PC에서 갈피 개발 준비하기

## 도구와 권한

Windows의 PowerShell 또는 macOS의 터미널에서 Git, Codex, GitHub CLI가 준비됐는지 확인한다.

```sh
git --version
codex --version
gh --version
gh auth status
```

IDE에서만 Codex를 사용한다면 CLI 버전 확인 대신 IDE에서 새 세션을 연다. PowerShell이 스크립트 실행을 제한하는 경우 설치된 `codex.cmd`가 있다면 `codex.cmd --version`으로 확인할 수 있다. Hooks를 쓸 때는 Codex가 찾을 수 있는 Node.js 24도 확인한다. PATH가 CLI와 IDE에서 다를 수 있으므로 두 실행 환경을 별도로 점검한다.

Git 원격 접근과 GitHub CLI 인증은 따로 확인한다. 필요하면 해당 PC에서 직접 `gh auth login`을 진행한다. 인증이나 접근 권한을 확인할 수 없으면 해당 원격 상태를 미확인으로 남긴다. 토큰, 로그인 출력과 개인 설정은 공유하지 않는다.

## 저장소와 하네스

새로 시작할 때만 다음 명령으로 저장소를 받는다. 기존 Clone에서는 현재 브랜치를 유지한 채 아래 상태 확인부터 시작한다.

```sh
git clone https://github.com/jungyu333/galpi.git
cd galpi
```

```sh
git status --short --branch
git rev-parse HEAD
git remote get-url origin
git ls-remote --heads origin
gh repo view --json nameWithOwner
git check-ignore -v .local/sessions/current.md
git ls-files -- .local
```

- Git 원격과 GitHub 대상이 모두 `jungyu333/galpi`인지 확인한다. 원격 이름이 다르면 실제 연결을 확인한 뒤 명령에 반영한다.
- 마지막 두 명령에서 프로젝트의 제외 규칙이 표시되고 추적 파일 목록은 비어 있어야 한다. 그렇지 않으면 개인 기록 저장을 보류한다. 새 Clone에는 개인 기록이 없어도 된다.
- 저장소 루트에서 새 Codex 세션을 열고 [공통 지침](../../AGENTS.md), `.codex/config.toml`, `.codex/agents/`, `.agents/skills/`, `docs/workflows/`를 확인한다. 현재 세션에서 사용할 수 있는 역할과 스킬을 실제 목록과 대조한다. 파일이 존재해도 실행 권한과 모델 가용성은 PC마다 다를 수 있다.
- 현재 샌드박스와 저장소 접근 범위를 확인한다. 필요한 역할이나 검사가 없으면 누락을 보고하고 [리뷰 절차](../workflows/review.md)를 따른다.
- Phase 6 Hooks를 쓰려면 [운영 절차](../harness/hooks.md)의 실행 경로 확인과 프로젝트 훅 검토·신뢰를 마친다. 새 정의는 신뢰하기 전에 실행되지 않는다.

## 첫 요청

> [PC 간 복원 절차](../harness/cross-device.md)에 따라 진행 중인 갈피 작업을 찾아줘. 파일을 바꾸지 말고 확인한 커밋과 남은 검증, 다음 작업을 알려줘.
