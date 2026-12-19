# 흙별: 3D 인벤토리 + 별맥 유적 검수 빌드
인벤토리·가방은 실제 보유품을 읽는 3D 보드로 열립니다. 장비·재료·유물 탭, 페이지 이동, 기존 목록 복귀와 기존 장착 트랜잭션을 사용합니다. 별맥 유적의 같은 계단·맵에 회전판, 물길, 작은 석실을 붙입니다. 맞춘 물길과 도면 1회 기록은 월드 저장에 남습니다. 골드·채굴·낚시 규칙과 기존 스토리 보상은 손대지 않습니다.

## 로컬 검수
이 저장소의 복원본과 현재 운영 HTML은 같지 않습니다. 이 도구는 운영과 동일한 계열의, 권한 있는 팀 원본 HTML을 명시적으로 입력해서 격리 후보만 만듭니다. 검수에 사용한 원본 SHA-256은 `1708245dfcc9c8b54914c78232fe3db07f62e8e7f69307d9953d764303ba6275` 입니다. 패치 위치가 달라진 입력은 바뀐 부분 없이 오류로 종료합니다.

```sh
python3 tools/inventory-ruins/assemble.py /path/to/authorized/index.html /path/to/private-assets /tmp/sandstar-review --textured-frame
python3 -m http.server 8000 --directory /tmp/sandstar-review
```

팀 원본과 GLB·텍스처는 공개 트리에 넣지 않습니다. `private-inputs.json` 값과 일치하는 `hero.glb`, `turntable.glb`가 필요합니다. `--textured-frame`을 쓰면 `oak-coordinates.json`, `oak-web-texture.jpg`도 필요합니다. 옵션을 빼면 코드로 그린 기본 프레임을 씁니다. 기존 배경·음향 등은 팀 원본에 대응하는 정적 자산 경로에서 가져오며, 로컬 정적 자산이 없으면 생략될 수 있습니다.

출력은 기존 Worker 배포 대상이 아닙니다. `inventory-ruins-review-v1` 저장 슬롯을 쓰고 서비스 워커 설치를 끕니다. WebGL2 미지원 유적에서는 기존 렌더러로 계속 이동할 수 있으나 회전판과 석실은 표시되지 않습니다. 인벤토리는 기존 목록 버튼을 제공합니다.

브라우저 검수는 Playwright를 설치한 뒤 `REVIEW_DIR=/tmp/sandstar-review CHROMIUM_PATH=/path/to/chromium QUICK=1 node tools/inventory-ruins/browser-qa.cjs`로 실행합니다. 아이템·이동 좌표 초기화 코드는 테스트 서버에서만 주입됩니다. 출력 HTML에는 없습니다. 화면 폭 1024px 키보드와 390px 터치 에뮬레이션이며 Android 실기기를 대체하지 않습니다.
