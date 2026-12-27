# GitHub 작업 양식과 분류

Issue와 PR은 영어로 작성한다. 대화, 계획과 인수인계는 한국어로 유지한다. 분류의 원본은 [라벨 정의](../../.github/labels.json)와 [마일스톤 정의](../../.github/milestones.json)다. 이 파일들은 저장소 기준을 담으며 실제 GitHub 설정은 `gh`로 관리한다.

## Issue 작성

웹에서는 빈 이슈 작성을 끄고 [Issue Forms](../../.github/ISSUE_TEMPLATE/)의 Feature, Bug Report, Refactor, Chore, Documentation 중 하나를 선택하도록 한다. 각 양식은 해당 `type:` 라벨을 지정한다. 나머지 분류는 담당자가 확인해 추가한다. CLI에서는 선택한 양식의 공통 항목과 유형별 질문을 본문에 직접 작성한다.

GH-14는 두 단계로 확인한다. 제출 전에는 선택기의 5개 유형별 이름, 필수 입력란, 공개 안전 안내와 화면에 표시되는 사전 선택 라벨을 확인한다. 양식 파일의 `labels` 정의는 따로 대조한다. 제출 후 자동 지정은 별도 승인을 받은 실제 웹 이슈에서 수동 지정 없이 해당 유형 라벨이 붙은 경우에만 인정한다. 두 단계가 모두 확인돼야 INT-52를 통과한다. CLI에서 `--label`로 지정한 결과만 있으면 BLOCKED로 둔다. 테스트 목적의 공개 이슈는 만들지 않는다.

Issue에는 유형 라벨 하나와 우선순위 하나를 지정한다. 영역은 필요한 만큼, OS 라벨은 적용될 때만 선택한다. `status:`는 작업 중 상태 하나만 유지한다. Issue나 PR이 닫히면 열린 작업 상태를 나타내는 `status:` 라벨을 제거한다. Milestone은 작업이 속한 제품 단계나 Foundation을 고른다. 마감일은 설정하지 않는다.

GitHub `priority:`는 작업 간 실행 순서를 정하기 위한 운영 분류다. 제품 기능의 우선순위는 요구사항 문서가 원본이며 둘의 목적을 혼합하지 않는다.

버그 재현 정보에는 인증값, 개인 폴더 경로, 내부 저장소 정보와 세션 기록을 넣지 않는다. 재현용 자료가 필요하면 공개 가능한 최소 예제로 바꾼다.

## PR 작성

`.github/pull_request_template.md`의 모든 해당 섹션을 채운다. 적용할 검사가 아직 실행되지 않았으면 `PENDING`을 유지하고, 생략한 검사에는 `N/A`나 `SKIPPED`와 사유를 적는다. 리뷰 결과와 양 OS CI를 실제 상태로 기록한다. PR 체크리스트는 증거를 대신하지 않는다.

CLI로 작성할 때도 본문에 같은 근거를 넣는다. 이슈 번호를 본문에서 `Closes #17`처럼 연결하고, 라벨과 마일스톤은 각각 `--label`과 `--milestone`으로 지정한다. 실제 옵션은 `gh issue create --help`와 `gh pr create --help`에서 확인한다. GitHub CLI는 로컬 양식을 자동 입력한다고 가정하지 않는다.

```powershell
gh issue create --title "chore: add GitHub workflow forms" --body-file .local/issue-body.md --label "type: chore" --label "area: harness" --label "priority: P1" --label "status: in-progress" --milestone "Foundation"
gh pr create --base main --head chore/17-github-templates --title "chore: add GitHub workflow forms" --body-file .local/pr-body.md --label "type: chore" --label "area: harness" --label "priority: P1" --label "status: in-review" --milestone "Foundation"
```

`--body-file`은 해당 파일 내용 전체를 공개한다. 공개용 영어 초안만 별도로 작성해 검토하고, 개인 기록 파일을 지정하지 않는다. 예시의 이슈 번호와 브랜치 이름은 실제 작업 값에 맞춘다.

## 웹 양식 검증

Issue Forms는 [새 이슈 선택기](https://github.com/jungyu333/galpi/issues/new/choose)에서 확인한다. PR 본문은 [새 PR 비교 화면](https://github.com/jungyu333/galpi/compare)에서 실제 head와 base를 선택해 확인한다. Issue 양식은 이슈 제출 전에, PR 기본 본문은 실제 PR 제출 전에 확인한다. 웹 화면에서 본 입력란, 정의된 라벨, 제출 후 실제 라벨 부여, 기본 PR 본문을 각각 구분해 기록한다.

GitHub API에서 양식 파일이나 PR 템플릿 본문을 읽은 결과는 저장소 파일 공개 상태의 근거다. 브라우저에서 작성 화면이 렌더링된 증거는 아니다. `gh issue create`나 `gh pr create --body-file` 실행 결과도 웹 양식 또는 PR 자동 입력을 입증하지 않는다. 연결이 실패하면 브라우저와 기존 프로필을 임의로 바꾸지 말고 [문제 해결 절차](troubleshooting.md#chrome과-github)로 진단한다. 로그인 또는 연결 접근이 필요한 상태에서는 사용자에게 맡기고 해당 UI 검사를 미완료로 기록한다.

## 라벨 분류

| 분류 | 선택 규칙 |
|---|---|
| `type:` | 작업 종류 하나 |
| `priority:` | 작업 우선순위 하나 |
| `area:` | 영향을 받는 영역 하나 이상 |
| `os:` | OS 관련성에 따라 하나 |
| `status:` | `planned`, `in-progress`, `in-review`, `blocked` 중 현재 값 하나 |

상세 이름, 색상과 설명은 [라벨 정의](../../.github/labels.json)를 따른다. GitHub의 Open, Closed, Merged 상태와 프로젝트 작업 상태를 혼용하지 않는다. `IMPLEMENTED`와 `VERIFIED` 등 하네스 내부 단계는 세션과 검증 기록에서 추적한다. 병합은 별도 사용자 승인을 필요로 한다.

기존 GitHub 기본 라벨을 수정하거나 삭제하지 않는다. 신규 정의와 이름이 겹치면 기존 색상과 설명을 기록하고 보존하며, 별도 분류 체계 이름을 기존 라벨에 맞추지 않는다. 등록 전 현재 서버 목록과 정의 파일을 비교한다. PR 병합 뒤에도 새 이슈 작성 화면, 자동 라벨과 기본 PR 본문을 확인하기 전에는 웹 적용 검증을 완료로 보고하지 않는다.

## PC 간 인수인계

GitHub 이슈와 PR에는 공유된 커밋, 검증 결과, 리뷰 결과와 남은 작업만 기록한다. 개인 세션 기록, 비공개 계획·보고서, 자격 증명과 로컬 경로를 게시하지 않는다. 다른 PC에서 재개할 때는 현재 브랜치와 커밋을 GitHub 상태에 대조하고, 인수인계의 공개 정보 기준은 [교차 기기 복원 절차](cross-device.md)를 따른다.
