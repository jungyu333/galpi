# 갈피 디자인 스킬 사용법

[기존 개발 절차](overview.md)는 그대로 유지한다. 두 스킬은 이 저장소의 화면 작업에 쓰며 앱에 포함되지 않는다. 새 Codex 세션에서 저장소를 열고 아래처럼 요청할 수 있다.

| 스킬 | 사용 예시 |
|---|---|
| [Interface Design](../../.agents/skills/interface-design/SKILL.md) | `$interface-design 첫 프로젝트를 등록하는 빈 화면의 정보 배치 두 가지를 비교해 줘.` |
| [UI UX Pro Max](../../.agents/skills/ui-ux-pro-max/SKILL.md) | `$ui-ux-pro-max 폴더 선택을 취소했을 때 키보드 포커스가 어디로 돌아가야 할지 검토해 줘.` |

두 스킬 모두 [갈피 디자인 시스템](../../.interface-design/system.md)을 먼저 읽는다. Interface Design으로 작업 흐름과 화면 위계를 잡고 UI UX Pro Max로 구체적인 접근성이나 상호작용 문제를 확인한다. 시안과 검색 결과를 비교한 뒤 합의한 규칙만 공통 문서에 반영한다.

## 로컬 검색

저장소 루트에서 Python 3.11 이상으로 실행한다. Windows에서는 `python3`을 `py -3`으로 바꾼다. 별도 패키지 설치 없이 동작한다.

```sh
python3 -I -B .agents/skills/ui-ux-pro-max/scripts/search.py "keyboard focus dialog" --domain ux -n 2
python3 -I -B .agents/skills/ui-ux-pro-max/scripts/search.py "list stable keys" --stack react
python3 -I -B .agents/skills/ui-ux-pro-max/scripts/search.py "developer productivity workbench" --design-system --density 7
```

`-I`는 사용자 환경의 Python 모듈을 격리하고 `-B`는 바이트코드 캐시 생성을 막는다. 마지막 명령에 `--tokens css` 또는 `--tokens dtcg`를 추가하면 토큰 후보를 표준 출력으로 확인할 수 있다. Python이 없다면 [체크리스트](../../.agents/skills/ui-ux-pro-max/references/quick-reference.md)를 직접 참고한다.

## 출처와 유지 관리

| 원본과 고정 커밋 | 프로젝트 적용 범위 |
|---|---|
| [Interface Design](https://github.com/dammyjay93/interface-design/tree/2f9be3206855bcb2d1d0af262c8bae25cba6658d/.claude/skills/interface-design) · [MIT](../../.agents/skills/interface-design/LICENSE) | 시각 설계 지침과 Codex 메타데이터를 포함한다. 원본의 작업 절차와 저장 지침을 갈피의 승인 범위와 공통 문서에 맞췄다. |
| [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/tree/336a501bafa5d34c3d91f39b45d35636d410252b/.claude/skills/ui-ux-pro-max) · [MIT](../../.agents/skills/ui-ux-pro-max/LICENSE) | 검색용 CSV, 빠른 참조, 검색 엔진과 추천·토큰 생성 코드를 포함한다. 갈피용 지침과 읽기 전용 CLI를 사용한다. 미리보기, 파일 저장, 외부 폰트 삽입, 원본 개발용 테스트 및 카탈로그 갱신 자료는 제외했다. |

검색 결과의 URL, 예제 코드, 글꼴과 아이콘 정보는 참고 자료다. 원격 리소스를 앱에 연결하지 않는다. 실제 자산을 채택할 때는 해당 라이선스를 별도로 확인한다.

갱신 시 원본 커밋과 라이선스를 확인하고, 실행 경로와 파일 쓰기·통신 여부를 다시 검토한다. 두 스킬의 프로젝트용 지침을 보존한다. 새 세션에서 두 이름의 인식과 공통 문서 참조를 확인하고, 위 검색 예시와 지원하지 않는 저장 옵션 거부를 검사한다.
