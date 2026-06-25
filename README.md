# Child Voca

초등학생을 위한 영어 번역, 한국어 어휘 풀이, 예문 사전 웹앱입니다. 영어 단어와 영어 예문은 브라우저 내장 TTS로 들을 수 있습니다.

## 실행

1. `.env.example`을 참고해 `.env` 파일을 만듭니다.
2. `GEMINI_API_KEY`에는 Google AI Studio에서 발급한 Gemini API 키를 넣습니다.
3. `ADMIN_PASSWORD`를 관리자만 아는 값으로 바꿉니다.
4. 실행합니다.

예시:

```bash
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.5-flash
GEMINI_FALLBACK_MODELS=gemini-3.1-flash-lite,gemini-2.5-flash-lite,gemini-2.5-flash
ADMIN_PASSWORD=change-this-admin-password
PORT=4173
```

```bash
npm start
```

Node.js가 설치되어 있지 않다면 Node 18 이상을 설치해야 합니다.

## 화면

- 학생용 사전: `http://localhost:4173`
- 관리자 통계: `http://localhost:4173/admin.html`

검색 기록은 서버의 `data/search-log.jsonl`에 저장됩니다. API 키는 브라우저로 전달하지 않고 서버에서만 사용합니다.
영어를 입력하면 한국어 뜻을 알려주고, 한국어를 입력하면 자연스러운 영어 표현과 한국어 설명을 함께 보여줍니다.

## iPhone 사용

웹 기반으로 만들어져 iPhone 12 이상 Safari에서 바로 사용할 수 있습니다. 배포 후 Safari 공유 버튼에서 "홈 화면에 추가"를 누르면 가벼운 앱처럼 실행됩니다.
