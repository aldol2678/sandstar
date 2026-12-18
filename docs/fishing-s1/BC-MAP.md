# 《흙별》 도래 낚시터 · B/C 지도 검수판

기준: sandstar main `e156667500e3a3fd1447f3dc677d874b72687d90` (v44 빌드 경로).
기존 `fishing_01`을 사용한다. 낚시터 HUD의 **지도**로 현재 위치와 A/B/C 동선을 본다. 지도에서 자리를 선택해도 순간 이동하지 않는다.

- **A 완만한 강가 (12.6, 15.2)**: 기존 원본 그대로.
- **B 깊은 소 (19.2, 8)**: 선착장 상판·기둥 전경 및 어두운 깊은 바닥. 3D 선착장 무늬와 깊은 물 색을 맞췄다.
- **C 좁은 물살 (22.6, 19.6)**: 바위 상면·얕은 자갈 바닥·거품 띠. 3D에서도 바위 상면에 서고 거품 방향으로 물살을 읽을 수 있다.
- A의 캐릭터 아틀라스, 찌, 물고기, 원경 및 수면 타일을 재사용한다. 기존 충돌, 낚시 규칙·저장 스키마는 바꾸지 않았다. 세 자리에서 대기 프레임 발 기준점은 같은 논리 좌표(수면 −6)이며 B/C 전경 WebP의 상면 원본 행은 각각 48, 54다.

## 재생성 및 테스트
```sh
python tools/fishing-s1/make-bc-art.py
(cd assets/fishing-a && sha256sum -c SHA256SUMS.txt)
(cd assets/fishing-bc && sha256sum -c SHA256SUMS.txt)
bash tools/farm-cooking-b/build.sh /tmp/sandstar-fishing-preview
node tools/farm-cooking-b/serve.mjs /tmp/sandstar-fishing-preview/fcb-main.mjs 8790 --assets /tmp/sandstar-fishing-preview/assets
# Playwright + Chromium 설치 후:
node tools/fishing-s1/qa/bc-map.cjs http://127.0.0.1:8790/ ./qa-evidence pc
node tools/fishing-s1/qa/bc-map.cjs http://127.0.0.1:8790/ ./qa-evidence m390
```

PC는 방향키로 세 자리를 걸어서 이동한다. 390px는 Chromium의 모바일 화면/터치 에뮬레이션이며 자리 배치만 테스트 훅으로 지정한다. 두 화면의 캐스팅은 실제 클릭/터치로 실행한다. 2D 입질 화면은 기존 물고기 상태를 심은 시각 검수로, 자연 입질률·실제 포획·보상 검수는 아니다. 실기기·운영·GPU 미지원 화면은 이 판정에 포함되지 않는다.

## v2 시안
- B: 3D 사각 수심판을 경계가 없는 방사형 수심색으로 대체했다. 선착장 기둥은 잠긴 높이에 따라 색을 세 단계로 낮췄다.
- C: 물 위 반대편에 Meshy T3 Preview 암반 1개를 장식으로 배치했다. 두 바위면 사이 좁아지는 선을 따라 거품이 흐르고, 모션 줄이기에서는 정지한다. 원본 GLB 13,388바이트, 356 정점·700삼각형(요청 600), 텍스처 없음. 모델 원본은 비공개 릴리스 패킷에 포함하며, 브라우저는 외부 URL이나 GLTF 로더 없이 같은 정점·면을 인라인 형상으로 읽는다. 새 충돌·포획 규칙은 없다.
- 지도 점선은 현재 위치에서 시작한다. B 선착장에서 C로 갈 때 서쪽으로 빠진 뒤 남쪽 물가를 따라간다. 지도에서 자리를 지정하고 닫아야 방향이 최대 8.5초 표시되며, 자리 도착 시 숨는다.
- C에서 실제 던지기 계산과 같은 착수 링을 미리 보여준다. PC 마우스는 가리키는 곳을 추적하고, 터치는 기본 버튼의 착수점만 먼저 안내한다. 물 위 한 번 터치로 던지는 기존 입력은 유지했다.

## v3 외형 개선
- 같은 해안의 직선을 덜 보이게 하려고 Meshy 무텍스처 강둑 모델(764삼각형, 430정점)을 **8곳**에 넓이·각도를 달리해 배치했다. 모델 면은 외형 전용이다. 원래 지면·물 판정, 이동 좌표, 낚시 자리 진입점은 그대로다.
- Meshy 무텍스처 선착장 받침 모델(564삼각형, 306정점)을 **3곳**에 배치했다. 기존 갑판 높이(0.27), 충돌 및 플레이어의 발 기준점은 그대로다.
- 모델마다 인스턴싱된 오브젝트 하나를 쓴다. 강둑과 받침에 쓰인 삼각형 합계는 7,804개(764×8 + 564×3)다. 실기기 FPS 미측정.

## v4 표식·강둑 이음새·환경음
- A 갈대, B 나무 말뚝, C 물결을 같은 벡터 경로로 지도·자리 선택 버튼·3D 명찰·2D 대체 화면에 사용한다. 도형과 문자 라벨을 함께 보여 주며 색 구분에 의존하지 않는다.
- 기존 강둑 끝 8곳을 작은 자갈 24개로 덮어 연결선을 완화했다. 외형에만 적용되며 기존 충돌·이동·저장·낚시 규칙은 그대로다. 이번 판에 새 Meshy 작업은 없다.
- ElevenLabs Sound Effects v2, B와 C 각각 12초 루프 원본 1개. B는 잔물결/잔잔한 나무 소리, C는 바위 사이 흐름. 프로바이더 실행 기록은 각 20크레딧(합 40; 승인 견적 132). 파일은 비공개 릴리스 패킷에서만 제공하며 공개 저장소에는 넣지 않는다.
- 32kHz 모노 MP3, 합 190,744바이트. 원본의 끝·시작 180ms를 겹쳐 연결하고 크기·피크를 조정했다. 기존 효과음 설정을 따르고, 자리를 벗어나거나 음소거하면 잦아든다. 입질·겨루기 중에는 배경음을 더 낮춘다. A와 마을은 추가 배경음 없음. 플레이 안에서 새 외부 유료 요청 없음.
- 자동 검수는 WebAudio 디코딩·루프·전환·음소거·자리를 벗어날 때 정지 여부를 확인한다. 실기기 소리 크기·청음 취향·실제 포획 및 운영 검수는 범위 밖이다.


## 운영 배포 기록 (2026-12-18 13:06 KST)
- Cloudflare Worker `sandstar` v55: `0e1d2acb-f316-4376-9c36-13702831e1a5`, 배포 `bab8a519-57d7-4097-8c56-5e9d899e1816`, 운영 100%.
- 직전 롤백 기준 v54: `492b8cdf-b7b1-4db7-9a35-56e49c19b897`. 직전 운영 코드는 main `e156667500e3a3fd1447f3dc677d874b72687d90` 재빌드와 바이트 일치.
- 검수 빌드 모듈 SHA-256 `90c3b0059df0d99a691bc5bf4f287938ea1a78b05151513751cbffcd0b74c8ed`.
- 운영 전송 모듈 SHA-256 `f70d2b31a751613b7ed470a5492939e2794d19380192f6c504c1d97813a5fdc5`. 같은 게임 HTML을 사용하고, 기존 Cloudflare 정적 에셋은 그대로 유지한 채 새 WebP 5개와 MP3 2개만 Worker가 같은 경로로 제공한다. 저장 키·스키마와 서버 구성은 바꾸지 않았다.
- 운영 응답 검증 13/13: 타이틀과 게임 코드, healthz, 서비스 워커, 새 에셋 7개 및 대표 기존 에셋 3개(PWA 외). 실기기 성능과 사람 청음은 미검증.
- 운영 배포는 GitHub 병합과 별개이며 이 PR에서 운영 자동화·권한 설정은 변경하지 않는다.

## 공개 소스와 비공개 에셋
- 공개 트리에는 코드, 체크섬, 절차적으로 만든 WebP만 넣는다. 원본 Meshy GLB 3개와 ElevenLabs MP3 2개는 비공개 패킷에서 관리한다. 공개 트리만 빌드하면 대체 형태와 무배경음으로 동작한다.
- MP3를 고립된 원본 샘플로 공개하지 않는 이유: [ElevenCreative Sound Effects 약관](https://elevenlabs.io/creative-terms) Exhibit 4. 운영에서는 게임 배경음으로만 사용한다.
- 권한 있는 팀원이 전체 릴리스를 재현하려면 기존 비공개 `Sandstar-Fishing-BC-Map-v4.zip`을 확보한 뒤 아래를 실행한다. URL·서명 링크·키는 저장소에 두지 않는다.
```sh
python3 tools/fishing-s1/restore-v4-assets.py /path/to/Sandstar-Fishing-BC-Map-v4.zip
bash tools/farm-cooking-b/build.sh /tmp/sandstar-fishing-v4
python3 tools/fishing-s1/assemble-v4-worker.py /tmp/sandstar-fishing-v4/fcb-main.mjs /tmp/sandstar-fishing-v4/assets /tmp/sandstar-fishing-v4/fcb-release.mjs
sha256sum /tmp/sandstar-fishing-v4/fcb-release.mjs
```
