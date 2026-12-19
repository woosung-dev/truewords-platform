import type { HeroPromptInput } from "@truewords/api-client-ts/types";
import { slotNames } from "./api";
import { type Slot, slots } from "./schedule";

export const promptMethods = {
  guided: "시간대별 작성",
  free: "자유 작성",
  style: "화풍 전용",
} as const;

export const styles = {
  수채화:
    "종이의 흰빛이 살짝 비치는 투명한 수채화. 먼 풍경은 옅은 색으로 겹쳐 칠하고, 가까운 사물에는 가는 붓의 결을 남겨 주세요.",
  색연필: "미색 종이 위에 색연필을 여러 번 겹친 그림책 삽화. 짧은 선과 부드러운 명암으로 빛의 온도를 표현해 주세요.",
  과슈: "불투명한 과슈로 그린 풍경. 매트한 색면과 손으로 그린 가장자리, 작은 붓 자국을 살리고 그림자는 부드럽게 처리해 주세요.",
  담채화: "한지 위에 먹선과 담백한 채색을 얹은 풍경. 먼 산의 여백과 맑은 색의 번짐으로 깊이감을 만들어 주세요.",
};
export const blankPrompt: HeroPromptInput = {
  title: "",
  style: styles.수채화,
  scene: "",
  composition:
    "가로 3:2 화면. 왼쪽 위에 인사말이 놓일 차분한 여백을 두고, 주요 피사체는 오른쪽 중앙에 배치해 주세요. 위아래가 잘려도 중요한 부분이 보이도록 해 주세요.",
  dawn: "해가 뜨기 직전, 푸른 그늘과 수평선에 번지는 옅은 살구색 빛.",
  day: "맑은 자연광 아래 주변의 고유한 색과 형태가 선명하게 보이는 낮.",
  dusk: "해가 낮게 기울며 생긴 긴 그림자와 부드러운 주황빛 반사광.",
  night: "짙은 남색 하늘과 은은한 달빛. 어둠 속에서도 윤곽과 공간의 깊이가 보이게.",
};

export function buildPrompt(data: HeroPromptInput, mode: Slot | "all" | "style") {
  if (mode === "style" || data.method === "style") return data.style.trim();
  if (data.method === "free") return [data.style.trim(), data.scene.trim()].join("\n\n");
  const all = mode === "all";
  return [
    all
      ? "같은 풍경의 하루를 담은 독립된 이미지 파일 네 장을 새벽, 낮, 저녁, 밤 순서로 만들어 주세요. 한 화면에 모은 콜라주나 분할 그림은 제외해 주세요."
      : `훈독 홈 배경으로 쓸 ${slotNames[mode]} 그림 한 장을 만들어 주세요. 같은 장면의 참고 그림을 첨부했다면 구도와 화풍을 그대로 유지해 주세요.`,
    `[화풍]\n${data.style.trim()}`,
    `[장면]\n${data.scene.trim()}`,
    `[구도]\n${data.composition.trim()}`,
    "시점, 화각, 지평선, 사물의 위치와 크기를 고정하고 시간대별로 빛과 그림자만 자연스럽게 바꿔 주세요.",
    (all ? slots : [mode]).map((slot) => `[${slotNames[slot]}] ${data[slot].trim()}`).join("\n"),
    "화면을 그림으로 가득 채우고 글자, 숫자, 테두리, 로고, 워터마크, UI는 넣지 마세요.",
  ].join("\n\n");
}
