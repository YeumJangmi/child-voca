const form = document.querySelector("#search-form");
const queryInput = document.querySelector("#query");
const emptyState = document.querySelector("#empty-state");
const loadingState = document.querySelector("#loading-state");
const answerCard = document.querySelector("#answer-card");
const errorState = document.querySelector("#error-state");
const translationBlock = document.querySelector("#translation-block");
const translationHeading = document.querySelector("#translation-heading");
const meaningHeading = document.querySelector("#meaning-heading");
const similarBlock = document.querySelector("#similar-block");
const summaryBlock = document.querySelector("#summary-block");
const titleListenButton = document.querySelector("#title-listen");
const translationListenButton = document.querySelector("#translation-listen");
const inputListenButton = document.querySelector("#input-listen");

const typeLabels = {
  english_word: "영어 단어",
  english_sentence: "영어 문장",
  korean_word: "한국어 낱말",
  korean_sentence: "한국어 문장",
  unknown: "설명"
};

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(form);
  const query = String(formData.get("query") || "").trim();

  if (!query) {
    showError("검색할 단어나 문장을 입력해 주세요.");
    queryInput.focus();
    return;
  }

  setLoading(true);

  try {
    const response = await fetch("/api/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query })
    });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.error || "뜻을 가져오지 못했습니다.");
    }

    renderAnswer(payload.answer);
  } catch (error) {
    showError(error.message || "잠시 후 다시 시도해 주세요.");
  } finally {
    setLoading(false);
  }
});

queryInput.addEventListener("input", updateInputListenButton);
updateInputListenButton();

function setLoading(isLoading) {
  loadingState.classList.toggle("hidden", !isLoading);
  emptyState.classList.add("hidden");
  errorState.classList.add("hidden");
  if (isLoading) answerCard.classList.add("hidden");
  form.querySelector("button[type='submit']").disabled = isLoading;
}

function renderAnswer(answer) {
  answerCard.classList.remove("hidden");
  emptyState.classList.add("hidden");
  errorState.classList.add("hidden");

  const inputLanguage = answer.inputLanguage || inferInputLanguage(answer);
  const englishText = firstEnglishText(answer.englishText, answer.translation, answer.title);
  const translationIsEnglish = hasEnglish(answer.translation) && inputLanguage === "korean";

  document.querySelector("#answer-type").textContent = typeLabels[answer.type] || "설명";
  document.querySelector("#answer-title").textContent = answer.title || "검색 결과";
  document.querySelector("#simple-meaning").textContent = answer.simpleMeaning || "뜻을 찾지 못했어요.";

  meaningHeading.textContent = inputLanguage === "korean" ? "한국어 설명" : "뜻";
  setListenButton(titleListenButton, englishText);

  translationBlock.classList.toggle("hidden", !answer.translation);
  translationHeading.textContent = inputLanguage === "korean" ? "영어로 말하면" : "쉬운 번역";
  document.querySelector("#translation").textContent = answer.translation || "";
  setListenButton(translationListenButton, translationIsEnglish ? answer.translation : "");

  const examples = document.querySelector("#examples");
  examples.replaceChildren();
  const items = Array.isArray(answer.examples) ? answer.examples.filter((item) => item.text) : [];
  if (items.length === 0) {
    examples.append(makeEmptyLine("예문을 만들지 못했어요."));
  } else {
    items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "example-item";

      const textRow = document.createElement("div");
      textRow.className = "example-text-row";

      const text = document.createElement("p");
      text.className = "example-text";
      text.textContent = item.text;
      textRow.append(text);

      const exampleSpeech = firstEnglishText(item.speakText, item.text);
      if (exampleSpeech) {
        textRow.append(makeListenButton(exampleSpeech, "예문 듣기"));
      }

      const meaning = document.createElement("p");
      meaning.className = "example-meaning";
      meaning.textContent = item.meaning || "";

      row.append(textRow, meaning);
      examples.append(row);
    });
  }

  const similarWords = document.querySelector("#similar-words");
  similarWords.replaceChildren();
  const words = Array.isArray(answer.similarWords) ? answer.similarWords.filter(Boolean) : [];
  similarBlock.classList.toggle("hidden", words.length === 0);
  words.forEach((word) => {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = word;
    similarWords.append(chip);
  });

  summaryBlock.classList.toggle("hidden", !answer.childSummary);
  document.querySelector("#child-summary").textContent = answer.childSummary || "";

  const caution = document.querySelector("#caution");
  caution.classList.toggle("hidden", !answer.caution);
  caution.textContent = answer.caution || "";
}

function setListenButton(button, text) {
  const speechText = firstEnglishText(text);
  button.classList.toggle("hidden", !speechText);
  button.disabled = !speechText || !canSpeak();
  button.title = canSpeak() ? "영어 소리 듣기" : "이 브라우저에서는 음성 재생을 지원하지 않아요.";
  button.onclick = speechText ? () => speakEnglish(speechText) : null;
}

function updateInputListenButton() {
  setListenButton(inputListenButton, queryInput.value);
}

function makeListenButton(text, label) {
  const button = document.createElement("button");
  button.className = "listen-button compact";
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.innerHTML = '<svg aria-hidden="true" class="icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg> 듣기';
  setListenButton(button, text);
  return button;
}

function speakEnglish(text) {
  if (!canSpeak()) {
    showError("이 브라우저에서는 음성 재생을 지원하지 않아요.");
    return;
  }

  try {
    const url = `/api/tts?text=${encodeURIComponent(text)}`;
    const audio = new Audio(url);
    
    // Play might be blocked by browser without user interaction,
    // but since this is triggered by a click event, it should work.
    audio.play().catch(e => {
      console.error("Audio playback failed:", e);
      showError("음성을 재생할 수 없습니다. 다시 시도해 주세요.");
    });
  } catch (e) {
    showError("음성 재생 중 오류가 발생했습니다.");
  }
}

function canSpeak() {
  return typeof Audio !== "undefined";
}

function inferInputLanguage(answer) {
  if (answer.type?.startsWith("korean")) return "korean";
  if (answer.type?.startsWith("english")) return "english";
  return "unknown";
}

function firstEnglishText(...values) {
  for (const value of values) {
    const text = extractEnglishSpeech(value);
    if (text) return text;
  }
  return "";
}

function extractEnglishSpeech(value) {
  const text = String(value || "").trim();
  if (!hasEnglish(text)) return "";
  const matches = text.match(/[A-Za-z][A-Za-z0-9'’.,!?;:\-\s]*/g) || [];
  const longest = matches
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)[0];
  return longest || "";
}

function hasEnglish(text) {
  return /[A-Za-z]/.test(String(text || ""));
}

function showError(message) {
  emptyState.classList.add("hidden");
  answerCard.classList.add("hidden");
  loadingState.classList.add("hidden");
  errorState.classList.remove("hidden");
  errorState.textContent = message;
}

function makeEmptyLine(text) {
  const element = document.createElement("p");
  element.className = "muted-line";
  element.textContent = text;
  return element;
}
