import type { BgmTrackListResponse, BgmTrackPublic } from "@truewords/api-client-ts/types";
import { hoondokRequest as request } from "../../api-client";

// 훈독 배경음 (API-HD-083·084). 공개 목록이라 비로그인도 부른다. 파일 주소는 서버가 같은 origin 프록시 기준으로 준다.
export type { BgmTrackPublic };

export const bgmAPI = {
  tracks: async (): Promise<BgmTrackPublic[]> => (await request<BgmTrackListResponse>("/hoondok/bgm/tracks")).items,
};
