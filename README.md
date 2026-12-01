# Car Simulator

도시를 자유롭게 주행하고 기물을 파괴하는 RC 자동차 게임입니다. 지정 위치에서 Enter를 누르면 타임어택이나 1분 기물 파괴 미션을 시작할 수 있으며, 이름과 기록은 브라우저에 저장되고 각 미션의 순위 전광판에 표시됩니다.

조작: 방향키로 주행, Space로 점프, Shift로 브레이크, Ctrl로 부스터를 사용합니다. 타이틀의 도시 파괴 모드는 재시작하면 해제됩니다.

의존성을 설치한 뒤 개발 서버는 `npm run dev`, 일반 웹 배포 빌드는 `npm run build`로 실행합니다.

서버 없이 실행할 파일은 `npm run build:standalone`으로 생성합니다. 출력된 `standalone/index.html`을 Chrome 또는 Edge에서 열면 됩니다. JavaScript, 스타일, 게임 이미지를 한 파일에 포함하며, 이 파일만 다른 PC에 옮겨 실행할 수 있습니다. 생성된 `standalone/`, `dist/`와 작업용 `output/` 파일은 GitHub에 업로드하지 않습니다.
