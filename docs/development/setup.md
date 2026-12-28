# 새 PC에서 갈피 개발 준비하기

## 도구와 권한

Windows의 PowerShell 또는 macOS의 터미널에서 Git, Codex, GitHub CLI가 준비됐는지 확인한다.

```sh
git --version
codex --version
gh --version
gh auth status
```

IDE에서만 Codex를 사용한다면 CLI 버전 확인 대신 IDE에서 새 세션을 연다. PowerShell이 스크립트 실행을 제한하는 경우 설치된 `codex.cmd`가 있다면 `codex.cmd --version`으로 확인할 수 있다. 격리 회귀 테스트를 실행할 때는 Node.js 24를 확인한다. PATH가 CLI와 IDE에서 다를 수 있으므로 두 실행 환경을 별도로 점검한다.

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
- [수동 점검 절차](../harness/hooks.md)에 따라 인수인계와 Git 상태를 대조한다. 프로젝트 훅 등록이나 브라우저 연결은 필요 없다.

## 첫 요청

> [PC 간 복원 절차](../harness/cross-device.md)에 따라 진행 중인 갈피 작업을 찾아줘. 파일을 바꾸지 말고 확인한 커밋과 남은 검증, 다음 작업을 알려줘.

## 앱 개발 환경

개발 환경은 Node.js 24.15 이상인 24.x와 pnpm 12.28.0을 사용한다. 루트 `package.json`의 Node.js 범위는 `^24.15.0 || ^26.0.0`이다. 저장소 루트에서 의존성을 설치하고 현재 플랫폼용 Electron을 설치한다.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm --filter @galpi/desktop exec install-electron
```

개발 앱 실행, 빌드와 빌드 결과 실행 명령은 다음과 같다.

```sh
pnpm dev
pnpm build
pnpm start
```

개발 서버는 `127.0.0.1:5173`에만 바인딩하며 포트가 사용 중이면 시작하지 않는다. 이미 실행 중이면 macOS의 Dock이나 Windows 작업 표시줄에서 Galpi Dev 창을 선택한다. 서버를 다시 시작하려면 기존 개발 터미널에서 Ctrl+C로 종료한 뒤 `pnpm dev`를 실행한다.

[기본 창](desktop-window.png)을 확인할 수 있으며 제품 UI와 데이터베이스, 프로젝트 관리 기능, 설치 패키지는 아직 구현되지 않았다.

workspace에 정의된 품질 및 테스트 명령은 다음과 같다.

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:integration
```

명령이 정의되어 있다는 사실은 검사 통과를 의미하지 않는다. 실행한 환경과 각 명령의 실제 결과를 따로 기록한다.

### GNU Make로 실행하기

저장소 루트에서 `make` 또는 `make help`를 실행하면 명령 목록이 나온다. macOS와 Windows에서 GNU Make를 사용한다. Windows에서 GNU Make가 없으면 아래 pnpm 명령을 직접 사용해도 된다.

| 명령 | 동작 | pnpm으로 실행 |
|---|---|---|
| `make install` | 잠금 파일 기준 설치 후 Electron 준비 | 위의 두 설치 명령을 순서대로 실행 |
| `make dev` | 개발 창 열기 | `pnpm dev` |
| `make build` | 정식 빌드 생성 | `pnpm build` |
| `make start` | 기존 빌드 실행 | `pnpm start` |
| `make run` | 새로 빌드한 뒤 실행 | `pnpm build` 후 `pnpm start` |
| `make lint` | 린트 검사 | `pnpm lint` |
| `make format` | 앱 소스와 설정 파일 포맷 수정 | `pnpm format` |
| `make format-check` | 파일을 수정하지 않고 포맷 검사 | `pnpm format:check` |
| `make typecheck` | 타입 검사 | `pnpm typecheck` |
| `make test` | 단위·컴포넌트 테스트 | `pnpm test` |
| `make test-integration` | 테스트 빌드와 Electron 통합 테스트 | `pnpm test:integration` |
| `make test-all` | 두 테스트 명령 실행 | `pnpm test` 후 `pnpm test:integration` |
| `make check` | CI와 같은 검사 | 포맷 검사, 린트, 타입 검사, 단위·컴포넌트 테스트, 빌드, 통합 테스트 순서 |
| `make clean` | 앱을 종료한 뒤 `apps/desktop/out`만 삭제 | 의존성과 사용자 데이터는 유지 |
