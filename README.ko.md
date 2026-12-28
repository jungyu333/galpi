# 갈피

[English](README.md) · 한국어

갈피는 여러 Git 프로젝트를 오갈 때 어디까지 작업했는지 떠올리고 바로 이어서 일할 수 있도록 돕는 Windows·macOS용 데스크톱 앱입니다.

**현재는 초기 개발 단계입니다.** Electron, React, TypeScript 앱과 기본 창이 추가됐습니다. 로컬 SQLite 초기화는 빈 `Profile` 테이블을 만듭니다. 프로젝트 관리, 프로필 행, 제품 UI와 설치 파일은 아직 구현하지 않았습니다.

## 로컬 실행

Node.js, pnpm, GNU Make를 준비한 뒤 처음 한 번 `make install`을 실행하고 `make dev`로 개발 창을 엽니다. 설치 과정에서 로컬 Prisma Client도 생성합니다. 현재 SQLite 기반은 빈 `Profile` 테이블만 만듭니다. 프로필 행과 나머지 데이터 모델은 아직 구현하지 않았습니다. `make`로 명령 목록을 보고 `make check`로 앱을 검증할 수 있습니다. 버전과 pnpm 명령, 로컬 데이터 경로와 복구 안내는 [개발 환경 준비](docs/development/setup.md)를 참고하세요.

## 프로젝트를 갈아탈 때

실패한 테스트를 고치던 중 다른 프로젝트에 급한 일이 생겼다고 가정해 보세요. 첫 버전에서는 다음 흐름을 지원할 예정입니다.

1. 단축키를 눌러 지금 작업하던 프로젝트에 “응답이 비어 있을 때 확인하기”처럼 한 줄로 갈피를 꽂습니다.
2. 돌아오면 빠른 팝업에서 프로젝트를 검색합니다. 브랜치, 변경 파일 수, 마지막 커밋과 고정한 갈피를 확인합니다.
3. Enter로 에디터를 열거나 단축키로 해당 폴더에서 터미널을 시작합니다.

같은 Git 저장소라도 작업 트리마다 갈피와 실행 설정을 따로 관리합니다. 갈피를 남기지 않았을 때는 대시보드의 최근 커밋에서 작업 흐름을 확인할 수 있습니다.

## 데이터 관리

첫 버전은 계정 없이 프로젝트 설정과 갈피를 로컬 SQLite에 저장할 계획입니다. 갈피는 Git 상태를 읽을 때 저장소를 변경하거나 원격에서 데이터를 가져오지 않습니다. 아직 올리지 않은 커밋 수는 로컬에 기록된 마지막 원격 상태를 기준으로 합니다. 현재 앱 골격에는 이 제품 동작이 구현되어 있지 않습니다.

이후에는 프로젝트별 Claude Code와 Codex 설정을 비교하고 관리하는 기능을 추가할 예정입니다.

## 문서

- [프로젝트 개요](docs/context.md) · [로드맵](docs/progress.md)
- [요구사항과 수용 기준](docs/requirements.md)
- [앱 구조](docs/architecture/overview.md) · [데이터 모델](docs/architecture/database.md) · [테스트](docs/architecture/testing.md)
- [개발 절차와 Codex 하네스](docs/harness/overview.md)
- [개발 환경 준비](docs/development/setup.md)

## 라이선스

[MIT](LICENSE)
