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
pnpm --filter @galpi/desktop generate
```

`make install`은 위 세 단계를 순서대로 실행한다. Prisma Client만 다시 생성하려면 저장소 루트에서 `pnpm --filter @galpi/desktop generate`를 실행한다.

개발 앱 실행, 빌드와 빌드 결과 실행 명령은 다음과 같다.

```sh
pnpm dev
pnpm build
pnpm start
```

개발 서버는 `127.0.0.1:5173`에만 바인딩하며 포트가 사용 중이면 시작하지 않는다. 이미 실행 중이면 macOS의 Dock이나 Windows 작업 표시줄에서 Galpi Dev 창을 선택한다. 서버를 다시 시작하려면 기존 개발 터미널에서 Ctrl+C로 종료한 뒤 `pnpm dev`를 실행한다.

메인 창을 닫으면 앱은 트레이에 남는다. macOS 메뉴 막대나 Windows 알림 영역에서 갈피 메뉴의 **창 열기**를 선택하면 기존 창으로 돌아간다. 트레이를 만들 수 없는 경우에는 창을 닫으면 앱도 종료된다. 같은 환경의 앱을 다시 실행해도 기존 창이 앞으로 온다. 개발 서버를 중복으로 시작하는 경우에는 위의 포트 제한이 적용된다. DB를 복사하거나 앱을 완전히 종료하려면 트레이에서 **종료**를 선택한다. macOS에서는 ⌘Q도 사용할 수 있다.

[기본 창](desktop-window.png)을 확인할 수 있다. 최초 실행 시 이름 없는 로컬 프로필과 `기본` 작업 공간, 프로필 설정이 생성된다. 등록과 대시보드는 개발 앱에서 사용할 수 있다. 설치 패키지는 후속 범위다.

### 전역 단축키

| 동작 | macOS | Windows |
|---|---|---|
| 빠른 팝업 | `⌘⇧K` | `Ctrl+Shift+K` |
| 갈피 꽂기 | `⌘⇧J` | `Ctrl+Shift+J` |

**환경 설정 → 전역 단축키**에서 빠른 팝업과 갈피 꽂기에 사용할 보조 키 조합과 영문자 또는 숫자를 고른다. 해제하려면 보조 키 목록에서 **사용 안 함**을 고른다. 하단의 **변경사항 저장**을 누르면 실행 도구와 단축키 변경 내용이 프로필에 함께 저장된다. 두 단축키를 맞바꿀 때는 두 행을 모두 수정한 뒤 저장한다. 같은 조합을 두 동작에 할당할 수 없다.

정식 환경에서는 저장할 때 OS에 등록을 시도한다. 다른 앱이나 시스템이 사용 중이어서 등록할 수 없으면 기존 값을 유지한다. 임시 키 해제가 지연되면 새 키를 등록하지 않는다. 잠시 후 **단축키 다시 확인**을 누른다. 개발·테스트 환경에서는 실제 키를 등록하거나 OS 충돌을 검사하지 않는다.

정식 환경에서는 시작할 때 빠른 팝업과 갈피 꽂기에 설정한 키를 등록한다. 다른 앱이 먼저 키를 사용하면 등록에 실패할 수 있다. 환경 설정에서 등록 상태를 확인하고 다른 조합으로 바꾼다.

### 갈피 꽂기

1. 다른 앱에서 Windows는 Ctrl+Shift+J, macOS는 ⌘⇧J를 누른다. 단축키를 바꿨다면 저장한 조합을 쓴다. 개발 환경에서는 메인 창 하단 상태 표시줄의 **갈피 꽂기**를 누른다. 프로젝트 상세의 **＋ 갈피 꽂기**는 현재 프로젝트 안에서 바로 입력한다.
2. 프로젝트 이름과 경로를 확인한다. 갈피에서 에디터나 터미널을 마지막으로 연 프로젝트가 기본 대상이다. 실행 이력이 없을 때는 프로젝트가 하나면 자동으로 선택되고 여러 개면 직접 고른다. 목록이 비어 있으면 메인 창에서 먼저 프로젝트를 등록한다.
3. 한 줄을 입력하고 Enter로 저장한다. Esc는 저장하지 않고 입력을 지운다. 저장이 실패하면 대상과 내용을 확인하고 다시 시도한다. 갈피 저장은 최근 실행 이력을 바꾸지 않는다.
4. 입력 도중 다른 창을 클릭하면 갈피 꽂기 창이 숨겨진다. 다시 호출하면 초안을 이어 쓸 수 있다. 앱을 완전히 종료하면 저장한 갈피만 남는다.

### 빠른 팝업

1. 메인 창 하단 상태 표시줄의 **검색**을 누르거나 다른 앱에서 등록한 단축키를 누른다. 개발·테스트 환경에서는 메인 창의 버튼을 사용한다.
2. 프로젝트를 검색하고 위·아래 화살표로 선택한다. Git 상태와 마지막 커밋, 고정된 미완료 갈피를 확인한다. 고정된 갈피가 없으면 가장 최근에 작성한 미완료 갈피가 나온다.
3. Enter로 기본 에디터, Shift+Enter로 터미널, Alt+Enter(macOS는 Option+Enter)로 대시보드를 연다. 실행에 실패하면 검색어와 선택을 유지한 채 도구 설정을 확인할 수 있다.
4. Esc를 누르거나 팝업 밖을 클릭하면 검색어와 선택이 초기화된다. 두 OS에서 실제 단축키 충돌, 한글 조합, Esc를 눌렀을 때 이전 앱으로 돌아가는지 별도로 확인한다.

### 실행 도구

1. 상단 톱니바퀴(**환경 설정**)에서 기본 에디터와 터미널을 선택하고 **변경사항 저장**을 누른다. 새로 설치한 도구가 보이지 않으면 **다시 찾기**를 누른다.
2. 목록에서 프로젝트를 선택하고 작업 폴더를 확인한다. **에디터** 또는 **터미널** 버튼에 마우스를 올리거나 Tab으로 이동해 프로그램 이름을 확인한 뒤 누른다. 외부 앱은 자체 설정에 따라 네트워크를 사용할 수 있다. 갈피는 메모나 Git 요약을 전달하지 않는다.
3. 도구가 사라졌다면 설정에서 다시 찾거나 다른 기본 도구를 선택한다. 작업 트리가 이동했다면 등록한 경로를 확인한다. 설정 후 열기 버튼을 다시 누른다.

Windows에서는 Program Files와 사용자 Programs 아래의 PyCharm·VS Code, Windows Terminal 실행 별칭과 시스템 Windows PowerShell을 확인한다. macOS에서는 시스템 및 사용자 응용 프로그램 폴더의 PyCharm·VS Code와 기본 Terminal을 확인한다. 사용자 지정 위치는 탐색되지 않을 수 있다. macOS에서 번들 실행 파일 이름이 `Code`인 VS Code 1.151.1은 현재 탐색되지 않는다. 자동 검사는 숨긴 Electron과 대체 실행기를 사용한다. 실제 설치본에서 기존 창 활성화와 터미널 시작 위치는 양 OS에서 별도로 확인한다.

### 로컬 데이터 위치와 복구

앱은 사용자 데이터 폴더 아래에 개발용 `Galpi Dev`와 정식 실행용 `Galpi` 폴더를 분리한다. Windows에서는 각각 `%APPDATA%\Galpi Dev`와 `%APPDATA%\Galpi`, macOS에서는 `~/Library/Application Support/Galpi Dev`와 `~/Library/Application Support/Galpi`에 둔다. 테스트 실행은 매번 임시 폴더를 사용한다.

각 앱 폴더에는 `database/galpi.sqlite`와 초기화 완료 표식 `.galpi-storage`가 있다. `database/backups`에는 스키마 업그레이드 직전의 검증된 SQLite 백업을 최대 3개 유지한다. DB는 WAL 모드로 열린다. 앱이 실행 중일 때 `galpi.sqlite`만 따로 복사하면 WAL의 커밋된 변경이 빠질 수 있으므로 수동 보관은 앱을 완전히 종료한 뒤 해당 앱 폴더 전체를 복사한다.

첫 실행은 버전 1 SQL로 프로필 테이블을 만들고 버전 2에서 기본 데이터를 함께 준비한다. 프로필이 하나도 없을 때만 이름 없는 프로필을 만든다. 각 프로필에 `기본` 작업 공간과 설정을 한 번씩 생성한다. 작업 공간은 색상 없음과 정렬 순서 0으로 시작한다. 설정은 자동 실행 끔, 갱신 주기 30초, 탐색 깊이 3, 시스템 테마로 시작한다. 단축키는 저장값이 없으면 OS별 기본 조합을 사용한다. 이 초기 데이터와 마이그레이션 버전 갱신은 같은 트랜잭션에서 커밋된다.

재실행은 프로필과 설정 값을 덮어쓰거나 기본 공간을 중복 생성하지 않는다. 기존 데이터베이스에는 WAL까지 포함하는 온라인 백업을 만든 뒤 검증하고 순서대로 업그레이드한다. 버전 2에서 기본 행이 사라진 상태는 정상적인 최초 실행으로 오인하지 않고 안전하게 중단한다.

첫 실행에서 검증을 마친 임시 폴더만 `database`로 옮긴다. 이동 전에 앱이 중단되면 다음 실행에서 새 임시 폴더로 다시 시도한다. 기존 DB 변경은 커밋 전에 실패하면 롤백된다. 커밋 후 WAL 전환이나 표식 기록이 실패하면 다음 실행에서 DB의 식별자와 버전, 무결성을 확인하고 남은 단계만 다시 시도한다.

DB가 유실됐거나 비어 있거나 다른 앱의 파일이면 초기화를 중단한다. 오류가 나면 다른 실행 중인 앱을 종료하고 다시 시도한다. 계속 실패하면 앱 종료 후 데이터 폴더 전체를 복사해 보관하고, `database/backups`에 백업이 있다면 함께 보존한다. 원본 DB, WAL/SHM 파일 또는 표식을 직접 삭제하거나 덮어쓰지 말고, 호환되는 백업 복구 여부를 확인한다. 현재 UI는 백업 복원을 제공하지 않는다.

WAL 전환만 재시도할 때는 직전 WAL 전환용 백업을 교체해 이전 스키마 백업을 보존한다. 앱을 강제로 종료하면 앱 폴더의 `.initial-*` 또는 `database/backups/.snapshot-*` 임시 폴더가 남을 수 있다. 앱을 완전히 종료하고 전체 폴더를 보관한 뒤 해당 실행에서 생긴 임시 폴더인지 확인한다. 확인된 폴더만 별도 안전한 위치로 옮기고, 앱을 다시 실행해 데이터가 정상인지 확인한 뒤 불필요한 임시 사본을 정리한다. 출처가 불분명하면 그대로 보존한다.

자동 통합 검사는 테스트용 Electron 프로세스에 `GALPI_SHOW_TEST_WINDOW=0`을 지정해 창을 숨긴다. 재기동 검사에서는 첫 프로세스 종료 후 테스트 DB 폴더만 새 임시 환경에 복사한다. 직접 화면을 확인할 때는 별도 개발 환경에서 `make dev`를 사용한다.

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
| `make install` | 잠금 파일 기준 설치, Electron 및 Prisma Client 준비 | 위의 세 설치 명령을 순서대로 실행 |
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
