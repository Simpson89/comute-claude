#!/bin/sh
# 배포 전에 실행: 파일 내용이 바뀌면 주소(?v=)도 바뀌어 브라우저가 옛 파일을 섞어 쓰지 않게 합니다.
cd "$(dirname "$0")" || exit 1
for f in style.css config.js data.js core.js app.js; do
  v=$(sha256sum "$f" | cut -c1-8)
  sed -i -E "s#\"$f(\?v=[0-9a-f]+)?\"#\"$f?v=$v\"#" index.html
done
