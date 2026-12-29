# 환승 시계

출발역과 도착역을 넣으면 지금 탈 열차, 환승 여유, 도착 시각을 보여주는 수도권 지하철 웹앱입니다.
기본값은 킨텍스 → 선바위, 환승 도보 4분입니다.

앱 주소: https://simpson89.github.io/comute-claude/

## 실시간 연결하기

연결 전에는 시간표로 동작합니다. 서울시 실시간 API는 http만 지원해서 https인 GitHub Pages가 직접 부를 수 없습니다. 그래서 무료 중계 서버를 하나 둡니다.

1. [서울 열린데이터광장](https://data.seoul.go.kr)에 가입하고 **실시간 지하철 인증키**를 신청합니다(하루 1,000건).
2. [Cloudflare에 배포하기](https://deploy.workers.cloudflare.com/?url=https://github.com/Simpson89/comute-claude/tree/main/worker)를 누르고, `SEOUL_KEY`를 물으면 인증키를 넣습니다.
   버튼이 안 되면 Cloudflare 대시보드에서 Worker를 새로 만들고 `worker/worker.js` 내용을 붙여넣은 뒤, 설정의 변수 및 비밀에 `SEOUL_KEY`를 비밀(Secret)로 추가합니다.
3. 나온 `https://….workers.dev` 주소를 앱 아래쪽 **실시간 연결 설정**에 넣습니다. 모든 기기에 적용하려면 `config.js`의 `LIVE_URL`에 적습니다.

인증키는 이 저장소에 올리지 마세요. 누구나 볼 수 있습니다.

## 계산 방식

- GTX-A 킨텍스–서울역 17분, 4호선 서울역–선바위 22분은 시간표 기준입니다.
- 위치가 잡힌 열차는 모두 실시간 예상 시각으로 보여줍니다. 지연은 열차번호로 시간표와 짝지어 계산하고, 번호를 모르는 시간대는 순서를 지켜 짝짓습니다.
- 시간표가 들어 있는 구간은 GTX-A 운정중앙–서울역과 4호선 서울역 ↔ 선바위 방면입니다. 다른 구간은 역당 평균 시간과 대기 4분으로 계산한 예상치이고, 실시간을 연결하면 열차 시각이 반영됩니다.
- 이미 떠난 열차도 볼 수 있습니다. 달리는 중이면 실제 위치로 도착 시각을 보정하고, 도착이 끝난 열차는 시간표 시각으로 보여줍니다(지난 운행의 실제 지연 기록은 저장하지 않습니다).
- 화면이 켜져 있을 때 20초마다 새 위치를 받고, 남은 시간은 1초마다 다시 계산합니다.

## 자료

- GTX-A: [운영사 열차시간표](https://www.gtx-a.com/trainT.do)
- 4호선: [선바위역 시간표](https://metro-time-info.appspot.com/en/seoul/seonbawi-first-last-train)
- 실시간: [서울시 지하철 실시간 도착정보](https://data.seoul.go.kr/dataList/OA-12764/S/1/datasetView.do)

2026년 12월 24일에 확인했습니다. 시간표가 개정되면 `data.js`를 고치면 됩니다.
