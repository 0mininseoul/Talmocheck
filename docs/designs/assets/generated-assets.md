# 자체 생성 에셋 기록

2026-09-11. 내장 이미지 생성 도구로 제작한 시안 원본이다. 실존 인물 사진을 사용하지 않았다. 파일은 원본 출력에서 복사했으며 수동 이미지 편집은 하지 않았다.

| 사용 파일 | 원본 생성 파일 | 비고 |
|---|---|---|
| brand/bald-mark.png | exec-bb81a2e7-0da1-4843-bb17-9dc3354b0a92.png | 흰 배경의 래스터 PNG. 헤더·랜딩·favicon 공통 |
| characters/variant-a.png | exec-928a8365-46a2-4aad-be9b-696d3f263e59.png | 성인 가상 인물 A, 1086×1448 |
| characters/variant-b.png | exec-b59a7742-27b6-4c60-b1e0-ae0bfa09f872.png | 성인 가상 인물 B, 1086×1448 |
| characters/variant-c.png | exec-ca320fff-2b5f-42c9-880f-ea92175fcff0.png | 성인 가상 인물 C, 1086×1448 |

생성 원본 디렉터리: /Users/youngminpark/.codex/generated_images/01a08271-b0ac-74a0-901c-7d4bac7fe0ca/

## 로고 최초 프롬프트

Use case: logo-brand. Create a single original icon-only logo for Korean playful hair-loss roast service '탈모 판독기'. One memorable bald adult head viewed frontally: wide smooth dome, tiny dark side hair at the ears, two simple narrowed eyes and a tiny off-center mischievous smirk. Friendly cheeky, not medical. Bold simple flat vector-style silhouette with clean geometric curves and uniform thick shapes that remain recognizable at 24px. Teal #0C8585 primary and very dark ink #191F28 sparingly, small simple white shine cutout on dome. Truly transparent background with alpha. Square 1024x1024 composition, icon fills 82% of width and height, centered. No text, letters, wordmark, badge, circle border, mockup, 3D, gradient, drop shadow, hair on top, watermark or multiple options. Clean usable production icon asset.

최초 출력의 이마 부분 투명 구멍이 부자연스러워 내장 이미지 편집으로 수정했다. 최종 출력은 흰 배경 PNG이며 투명 SVG를 확보한 것으로 설명하지 않는다. 위 프롬프트의 alpha·1024px 요구와 최종 파일의 형식/해상도는 다르다.

## 인물 생성 과정

[세 분기 비교 보드의 원본 프롬프트](../landing-and-character/image-prompt.txt)를 먼저 사용했다. 이후 보드를 참조해 A, B, C 인물을 각각 별도 세로 사진으로 생성했다. 개별 생성 요청의 요지는 해당 분기의 얼굴을 유지하고, 28세 전후의 가상 한국 성인 여성·크림색 블라우스·따뜻한 회색 배경·눈높이 구도·부드러운 조명을 맞추며 모든 제목·라벨·테두리를 제거하는 것이었다. 이 문단은 개별 요청의 요약이다.

현재 HTML은 한 분기의 사진과 카피만 표시한다. 검토용 비교 보드에 있던 옛 제목/위쪽 라벨은 사용하지 않는다. 최신 제목은 ‘미래 니 와이프 얼굴’, 생성 안내는 사진 아래의 11px 문구다.

운영 API용 프롬프트는 [서버 모듈](../../../server/character-image.mjs)에 별도로 보관한다. 내장 생성 도구의 샘플과 운영 모델의 출력을 동일한 것으로 보장하지 않는다.
