# 로컬 데이터 설계

2026-12-26. 논리 모델은 7개 테이블로 구성한다. [요구사항](../requirements.md)의 FR-07~08, FR-14~19, FR-32~33, FR-64~65, NFR-08과 연결된다. FR-14는 마이그레이션 0002에서 최초 실행 데이터를 만든다. 0003에서 `Project`, 0004에서 `Note`, 0005에서 `LaunchTool`을 추가해 현재 여섯 테이블을 사용한다. `ProjectSettings`는 후속 P1 범위다.

## 1단계 ERD

```mermaid
erDiagram
    Profile ||--|{ Workspace : owns
    Profile ||--|| ProfileSettings : has
    Profile ||--o{ LaunchTool : configures
    Workspace ||--o{ Project : contains
    Project ||--o{ Note : owns
    Project ||--o| ProjectSettings : overrides
    LaunchTool o|--o{ ProfileSettings : defaultEditor
    LaunchTool o|--o{ ProfileSettings : defaultTerminal
    LaunchTool o|--o{ ProjectSettings : editor
    LaunchTool o|--o{ ProjectSettings : terminal
    Profile {
        string id PK
        string displayName "nullable"
        datetime createdAt
        datetime updatedAt
    }
    Workspace {
        string id PK
        string profileId FK
        string name
        string color "nullable"
        bool isDefault
        int sortOrder
        datetime createdAt
        datetime updatedAt
    }
    Project {
        string id PK
        string workspaceId FK
        string name
        string path
        string normalizedPath
        string status
        bool isPinned
        datetime lastOpenedAt "nullable"
        datetime deletedAt "nullable"
        datetime createdAt
        datetime updatedAt
    }
    Note {
        string id PK
        string projectId FK
        string content
        bool isCompleted
        bool isPinned
        datetime completedAt "nullable"
        datetime deletedAt "nullable"
        string importedFromNoteId "nullable"
        datetime createdAt
        datetime updatedAt
    }
    ProfileSettings {
        string id PK
        string profileId FK, UK
        string defaultEditorId FK "nullable"
        string defaultTerminalId FK "nullable"
        string quickPopupShortcut "nullable"
        string noteShortcut "nullable"
        bool autoLaunch
        int refreshInterval
        int scanDepth
        string theme
        datetime createdAt
        datetime updatedAt
    }
    ProjectSettings {
        string id PK
        string projectId FK, UK
        string editorId FK "nullable"
        string terminalId FK "nullable"
        datetime createdAt
        datetime updatedAt
    }
    LaunchTool {
        string id PK
        string profileId FK
        string key
        string type
        string name
        string executable
        json arguments
        bool isCustom
        datetime createdAt
        datetime updatedAt
    }
```

프로필 생성 시 기본 공간과 설정을 함께 만든다. 설정의 소유자 ID는 각각 고유하다. 실행 도구 참조는 같은 프로필 안에서 에디터·터미널 유형을 구분하고 삭제 시 비운다. 프로젝트 설정이 비어 있으면 프로필 기본값을 따른다.

| 모델 | 관계와 책임 |
|---|---|
| Profile | 최초 실행 시 기본 프로필을 한 번 생성한다. 다중 프로필과 온라인 계정은 보류한다 |
| Workspace | 프로필에 속한다. 기본 공간 하나를 유지하고 이름과 색상을 관리한다 |
| Project | 한 공간에 속한다. 표시 이름, 경로, 비교용 경로, 고정 여부, 활동 상태, 마지막 실행 시각을 관리한다 |
| Note | 프로젝트에 속한다. 본문, 고정 여부, 완료 여부와 완료 시각을 관리한다 |
| ProfileSettings | 프로필별 기본 실행 도구, 단축키, 자동 실행, 갱신 주기, 탐색 깊이를 관리한다 |
| ProjectSettings | 프로젝트별 에디터와 터미널 재정의를 관리한다 |
| LaunchTool | 프로필별 실행 도구의 종류, 실행 파일과 인자를 관리한다 |

0005는 ProfileSettings에 기본 에디터와 터미널 참조를 추가한다. 같은 프로필과 올바른 도구 유형을 트리거로 검사하고 도구가 삭제되면 참조를 비운다. 실행 시 저장된 도구 키를 현재 탐색 결과와 대조한다. DB에 기록된 실행 파일과 인자는 명령으로 재사용하지 않는다. 외부 요청을 보낸 뒤 별도 트랜잭션에서 lastOpenedAt을 더 최근 시각으로만 갱신한다.

별도 ProjectActivity 이력 테이블은 보류한다. 기본 모델은 PascalCase, 필드는 camelCase를 쓴다. 기본키는 UUID v7을 SQLite TEXT로 저장한다. createdAt과 updatedAt은 별도로 UTC로 저장하고 화면에서 현지 시각으로 변환한다.

## 마지막 작업 프로젝트 (FR-03, FR-31)

갈피에서 에디터 또는 터미널로 프로젝트 열기에 성공했을 때만 Project.lastOpenedAt을 갱신한다. 등록 직후에는 값이 없다. 대시보드 조회, 실행 실패, 외부 앱에서 직접 전환한 동작은 기록하지 않는다. 목록의 최근 순서에는 마지막 커밋 시각도 반영하지만 갈피 꽂기의 기본 대상은 lastOpenedAt만으로 판단한다.

갈피 꽂기에서는 등록 해제된 프로젝트를 제외하고 lastOpenedAt이 가장 최근인 프로젝트를 기본 선택한다. 남은 프로젝트 모두 실행 이력이 없으면 하나일 때만 자동 선택한다. 여러 개면 선택을 요청하고, 없으면 등록을 안내한다. Note.projectId는 필수이며 선택이나 저장만으로 lastOpenedAt을 갱신하지 않는다.

## 2단계의 연결과 복원 정보

아래는 [외부 도구 실행](ai-integration.md)을 도입할 때 검토할 논리 관계다. 1단계 모델과 현재 마이그레이션은 유지한다.

- 에디터·터미널은 기존 LaunchTool과 프로필·프로젝트 설정을 재사용한다. 공간별 기본값과 제한은 분리한다. 저장한 환경은 프로젝트와 도구 참조로 구성한다. 경로 재연결, 실행 파일·인자 변경, 적용 도구 교체 시 같은 ID라도 해당 복원 항목을 무효화한다. 사용자가 현재 대상을 다시 선택해야 유효해진다. 창 이력이나 AI 실행으로 Project.lastOpenedAt을 채우지 않는다.
- 프로필 하나에 여러 AI 도구 연결을 둔다. 프로젝트와 연결은 같은 프로필 안에서 다대다이며 같은 쌍의 중복을 막는다. 프로젝트가 명시적으로 지정하는 기본 연결은 연결된 대상 중 최대 하나다. 용도와 기능별 동의는 프로젝트에 속한다.
- 외부 선택기만으로 충분하면 세션을 저장하지 않는다. 직접 재개에 필요하다면 프로젝트·도구·인증 환경에 묶인 최소 참조만 검토한다. 참조 자체가 비밀이거나 접근 권한을 주면 저장하지 않는다. 인증 상태는 일시적으로만 사용한다. 인증 비밀, 원시 응답, 대화 원문은 DB·로그·백업에 남기지 않는다.
- 공간 이동·삭제 시 기존 프로젝트 ID와 명시적 설정을 보존한다. 상속과 제한을 다시 계산하고 외부 실행 권한이 늘어날 수 있으면 재확인 전까지 보류한다. 등록 해제된 대상은 실행에서 제외하고 갈피만 가져올 때는 연결·동의를 복사하지 않는다.
- 경로 재연결, 인증 환경 변경, 휴지통·백업 복원 시 이전 세션 참조를 무효화한다. 현재 루트·도구·정책과 인증 범위를 재검증하기 전에는 외부 동작을 복원하지 않는다. 백업에서 복원한 외부 실행·분석 동의는 비활성 상태로 두고 현재 용도와 정책에서 허용되는 기능별로 다시 동의를 받는다. 저장한 환경도 재선택 전까지 무효로 둔다. 브랜치 변경만으로 프로젝트를 교체하지 않는다.

## 갈피 고정과 정렬 (FR-32, FR-42)

0004에서 Note.projectId는 Project.id를 참조한다. M2에서는 본문과 고정·완료 상태를 관리하며 삭제와 가져오기는 제공하지 않는다. Note.isPinned의 기본값은 false다. 삭제되지 않은 미완료 갈피만 프로젝트별로 최대 하나 고정한다. 기존 고정 해제와 새 고정은 한 트랜잭션으로 처리하고 완료 시 고정을 해제한다. 고정된 행의 projectId에 부분 고유 인덱스를 두어 동시 요청에도 중복을 막는다.

휴지통 항목을 제외하고 고정 항목, 나머지 미완료(createdAt 내림차순), 완료(completedAt 내림차순)로 정렬한다. updatedAt은 정렬에 쓰지 않는다. 빠른 팝업은 같은 순서의 첫 미완료 항목만 표시하고 없으면 갈피 영역을 숨긴다.

## 삭제와 무결성

- 진행, 멈춤, 끝남 상태와 deletedAt을 분리한다. 폴더 유실은 파일 시스템에서 확인하는 상태다. 유실 시 등록 정보와 갈피를 유지한다.
- 프로젝트와 갈피는 논리 삭제한다. 삭제된 프로젝트의 설정과 갈피는 함께 보존하고 프로젝트 영구 삭제 시 정리한다. 복원할 때 개별적으로 삭제한 갈피를 임의로 되살리지 않는다.
- 작업 공간 삭제는 기본 공간으로 프로젝트를 옮긴 뒤 같은 트랜잭션에서 처리한다. 실제 폴더와 프로젝트 ID는 유지한다.
- Project.id는 작업 트리별 UUID v7이다. path에는 선택한 하위 폴더 대신 Git 작업 트리 루트를 저장한다. 연결된 작업 트리는 공통 Git 디렉터리를 공유해도 각각 별도 ID, 갈피, 실행 설정을 갖는다. 브랜치명과 공통 Git 디렉터리는 중복 판정 키로 쓰지 않는다.
- 작업 공간 전체에서 등록 중인 작업 트리 루트의 중복을 막는다. 0003에서 deletedAt이 없는 행의 normalizedPath에 부분 고유 인덱스를 둔다. 등록이 겹치면 기존 프로젝트 ID를 반환한다.
- 실행 도구 삭제 시 참조를 정리하고 기본값으로 돌아간다. 기본 프로필과 기본 공간은 삭제하지 않는다.

## 복원 충돌 처리 (FR-19)

휴지통 프로젝트의 루트를 이미 다른 프로젝트가 사용 중이면 두 프로젝트와 갈피 수를 표시한다. 취소하면 양쪽 모두 변경하지 않는다. 다른 작업 트리에 연결하면 아래 재연결 절차에 따라 기존 UUID를 복원한다. 현재 프로젝트에 갈피만 가져오면 설정, 고정 여부, 실행 기록은 합치지 않는다. 같은 요청을 다시 시도해도 중복을 만들지 않는다.

원래 프로젝트와 갈피는 휴지통에서 기존 보관 기한까지 유지한다. 개별 삭제되지 않은 갈피를 모두 새 UUID로 복사하고 본문, 완료 여부와 완료 시각을 보존한다. 전체 복사는 한 트랜잭션에서 처리하며 실패하면 부분 결과를 남기지 않는다.

직접 작성한 갈피의 importedFromNoteId는 비운다. 복사본에는 가져온 갈피의 ID를 기록한다. 이 값은 출처 기록용이며 외래키가 아니므로 원본을 영구 삭제해도 복사본이 남는다. (projectId, importedFromNoteId) 조합에 고유 제약을 둔다. 재시도 시 이미 가져온 항목은 건너뛰고 복사본의 수정 사항을 덮어쓰지 않는다. 본문이 같아도 원본 ID가 다르면 별도 갈피다.

## 경로 판정과 재연결

1. 단일·일괄 등록 및 재연결에 같은 판정 절차를 쓴다. 선택 경로의 존재와 접근 권한을 구분해 확인하고 Git에서 작업 트리 루트를 얻는다.
2. path는 열기용 루트 경로다. normalizedPath는 realpath로 심볼릭 링크와 Windows Junction을 해소한 실제 루트에서 만든다. 파일 시스템의 대소문자 구분을 존중하고 일괄 소문자 변환은 하지 않는다.
3. 등록 중인 동일 루트는 중복으로 처리하고 휴지통에만 있으면 FR-18을 적용한다. 일괄 탐색에서는 이미 방문한 실제 디렉터리를 다시 순회하지 않는다.
4. 폴더 이동은 사용자가 새 위치를 지정한다. Git 유효성과 다른 프로젝트와의 중복을 확인한 뒤 경로를 갱신하고 기존 Git 캐시를 무효화한다. UUID, 작업 공간, 갈피, 설정은 유지한다. 파일 식별자 기반 자동 추적은 보류한다.

## 운영 원칙

- 구현 상태: 개발과 정식 실행은 Electron 사용자 데이터 폴더 아래 각각 `Galpi Dev`와 `Galpi`를 사용하고, 테스트는 임시 폴더를 쓴다. 각 폴더의 `database/galpi.sqlite`는 WAL 모드로 열리며 Prisma Client는 Main에서 공유하고 종료 시 연결을 닫는다. DB와 `database` 디렉터리는 POSIX 플랫폼에서 각각 0600과 0700 권한으로 제한한다.
- 구현 상태: `apps/desktop/src/main/infrastructure/database/index.ts`에서 순서형 SQL을 raw import한다. 0001은 `Profile` 테이블을 만든다. 0002는 빈 DB에 이름 없는 프로필 하나를 만들고, 각 프로필에 기본 작업 공간과 설정을 하나씩 만든다. 프로필별 부분 고유 인덱스는 기본 공간의 중복만 막고 일반 공간은 여러 개 허용한다. `기본` 공간에는 정렬 순서 0과 색상 없음을 지정한다. 설정 초기값은 자동 실행 끔, 갱신 30초, 탐색 깊이 3, 시스템 테마이며 단축키 두 열의 초기값은 `NULL`이다. M4-2에서 `NULL`은 OS별 기본 조합, 빈 문자열은 사용자가 해제한 상태, 그 외 유효한 문자열은 지정한 조합으로 읽는다. 마이그레이션 실행기는 연속 번호를 확인하고 스키마와 초기 데이터를 같은 트랜잭션에서 적용한다. `application_id`를 GALP (`0x47414c50`)로 기록·검사해 다른 SQLite 파일을 거부한다.
- 재실행은 프로필, 기본 공간, 설정의 기존 행과 값을 보존한다. 0003 적용 전에도 기존 프로필의 기본 공간과 설정을 검사한다. 버전 2 이상 DB에서 기본 행이 수동으로 없어져도 새 기본 행을 자동 보충하지 않으며, 손상 상태로 보고 안전하게 멈춘다.
- 구현 상태: 기존 DB 변경 전 `database/backups`에 SQLite 온라인 백업을 생성하고 무결성과 버전을 확인한다. 성공적으로 검증된 백업은 최대 3개 유지한다. 앱이 실행 중일 때 기본 DB 파일만 수동 복사하지 말고, 수동 보관은 앱 종료 후 데이터 폴더 전체를 복사한다. 커밋 전 오류는 트랜잭션을 롤백한다. 커밋 후 WAL 전환이나 표식 기록에 실패하면 다음 실행에서 버전을 다시 확인하고 완료한 SQL을 건너뛴다. DB 폴더가 있으나 DB가 없거나 유효하지 않은 상태는 새 DB로 간주하지 않고 오류로 멈춘다. 오류 UI는 앱 종료 및 데이터 폴더 열기를 제공하며 원본을 삭제하지 말도록 안내한다. 백업 복원 UI는 아직 없다.
- 설계 원칙: 외래키 및 DB 제약과 앱 검증을 병행한다. 프로젝트 목록과 갈피 조회 등 실제 쿼리를 기준으로 인덱스를 고른다. 충돌 가능성이 있는 수정만 낙관적 잠금을 적용한다.
- 설계 원칙: 여러 변경이 함께 성공해야 할 때만 짧은 트랜잭션으로 묶는다. Git 실행, 외부 도구, 사용자 입력 대기를 포함하지 않는다. 잠금 재시도는 제한한다.
- busy_timeout 3초와 synchronous FULL은 검증 후보이다. 드라이버의 Main 응답성 및 패키징 호환성을 확인한 뒤 확정한다.

## 단일 등록과 조회 (M1-1)

기본 공간이 하나일 때만 새 프로젝트를 등록한다. 복수 프로필의 기본 공간 중 하나를 임의로 고르지 않는다. 이름은 루트 폴더명이며 최초 상태는 진행 중(`active`), 고정은 해제, 마지막 실행 시각은 비어 있다. Git 상태는 저장하지 않는다. 목록 조회는 폴더 접근이나 Git 실행을 기다리지 않고 등록된 행을 반환한다. 폴더가 사라져도 기존 행을 삭제하거나 상태를 바꾸지 않는다.

## 업데이트와 복구

1. 기존 DB의 상태와 버전을 확인한다. 최초 실행은 별도 임시 디렉터리에서 검증한 뒤 폴더 이름을 변경해 공개한다. 환경 폴더와 DB 경로의 심볼릭 링크 및 DB와 보조 파일의 하드 링크를 거부하고 더 새로운 DB에는 쓰지 않는다.
2. P1부터 변경 직전 WAL까지 반영한 일관된 백업을 만든다. 실패하면 적용을 중단한다. 기존 배포 SQL은 수정하지 않는다.
3. 구현 상태: `apps/desktop/prisma/migrations` SQL을 빌드에 포함해 순서대로 적용하고 무결성을 확인한다. 마이그레이션 전 백업 실패나 SQL 오류 시 원본을 보존하고 적용을 중단한다. 제품 동작으로 검증된 백업 복원 절차는 아직 제공하지 않는다.
4. P2에서 정기·수동 백업과 설정 화면 복원을 추가한다. 마이그레이션 전 3개, 일일 7개, 복원 전 3개를 각각 보관한다. 수동 백업은 사용자가 관리한다.
5. 백업에는 휴지통을 포함한 앱 DB만 담는다. 실제 저장소, 로그, 캐시, 인증 정보는 제외한다. 기존 백업의 삭제 데이터 잔존 여부를 사용자에게 알린다.
