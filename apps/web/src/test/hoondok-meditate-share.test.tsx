import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/meditate",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/features/hoondok/api-client", () => ({ hoondokRequest: vi.fn() }));

import { hoondokRequest } from "@/features/hoondok/api-client";
import { MeditateShare, usePrayerShare } from "@/features/hoondok/meditate/share/meditate-share";

const USER = { user: { id: "u1", email: "a@b.c", display_name: "효진" } };
const SOURCE = { marked: ["사랑은 주는 것이다."], find: "주는 사랑", act: "전화하기" };
const ITEM = {
  id: "s1",
  author: "익명의 식구",
  is_mine: false,
  created_at: "2026-12-12T01:00:00Z",
  marked: ["참사랑은 위하여 사는 것이다."],
  find_text: "",
  act_text: "안아 주기",
};

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

type Routes = Record<string, unknown>;
function route(routes: Routes) {
  vi.mocked(hoondokRequest).mockImplementation(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${path.split("?")[0]}`;
    if (key in routes) {
      const value = routes[key];
      if (value instanceof Error) throw value;
      return typeof value === "function" ? value(init) : value;
    }
    throw new Error(`unexpected ${key}`);
  });
}

const calls = (method: string) =>
  vi.mocked(hoondokRequest).mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === method);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("훈독 나눔", () => {
  it("비로그인이면 나누기 대신 로그인 안내와 잠긴 숫자만 보인다", async () => {
    route({
      "GET /hoondok/auth/me": null,
      "GET /hoondok/meditate/shares": { date: "2026-12-12", content_id: "c1", is_unlocked: false, count: 3, items: [] },
    });
    render(wrap(<MeditateShare contentId="c1" source={SOURCE} isRecorded={false} />));
    expect(await screen.findByText(/오늘 3명이 나눴어요/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "로그인하고 오늘 훈독 간직하기" })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2Fmeditate",
    );
    expect(screen.queryByRole("button", { name: "내 나눔" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("처음에는 아무것도 켜지 않고, 켠 항목만 보낸다", async () => {
    route({
      "GET /hoondok/auth/me": USER,
      "GET /hoondok/me/meditate/share": { share: null, show_name: false, is_hidden: false },
      "GET /hoondok/meditate/shares": { date: "2026-12-12", content_id: "c1", is_unlocked: true, count: 0, items: [] },
      "PUT /hoondok/me/meditate/share": {
        share: { ...ITEM, id: "mine", author: "익명의 식구", is_mine: true, marked: [], act_text: "전화하기" },
        show_name: false,
        is_hidden: false,
      },
    });
    render(wrap(<MeditateShare contentId="c1" source={SOURCE} isRecorded />));
    fireEvent.click(await screen.findByRole("button", { name: "내 나눔" }));
    fireEvent.click(await screen.findByRole("button", { name: "내 나눔 작성하기" }));
    const submit = await screen.findByRole("button", { name: "나누기" });
    for (const box of screen.getAllByRole("checkbox")) expect(box).not.toBeChecked();
    expect(submit).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: /실천/ }));
    fireEvent.click(submit);
    await waitFor(() => expect(calls("PUT")).toHaveLength(1));
    expect(JSON.parse(String((calls("PUT")[0][1] as RequestInit).body))).toEqual({
      content_id: "c1",
      marked: [],
      find_text: "",
      act_text: "전화하기",
      show_name: false,
    });
    expect(await screen.findByText(/익명으로 나눴어요/)).toBeInTheDocument();
  });

  it("마친 사용자에게는 식구들의 나눔이 보이고, 내 나눔은 내릴 수 있다", async () => {
    route({
      "GET /hoondok/auth/me": USER,
      "GET /hoondok/me/meditate/share": {
        share: { ...ITEM, id: "mine", author: "효진", is_mine: true },
        show_name: true,
        is_hidden: false,
      },
      "GET /hoondok/meditate/shares": {
        date: "2026-12-12",
        content_id: "c1",
        is_unlocked: true,
        count: 2,
        items: [{ ...ITEM, id: "mine", author: "효진", is_mine: true, act_text: "내 실천" }, ITEM],
      },
      "DELETE /hoondok/me/meditate/share": undefined,
    });
    render(wrap(<MeditateShare contentId="c1" source={SOURCE} isRecorded />));
    const list = await screen.findByRole("list", { name: "식구들의 나눔" });
    expect(list).toHaveTextContent("익명의 식구");
    expect(list).toHaveTextContent("참사랑은 위하여 사는 것이다.");
    expect(screen.getByRole("button", { name: "전체", pressed: true })).toBeInTheDocument();
    expect(list).toHaveTextContent("내 실천");
    expect(screen.getAllByText("효진 · 나")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "나눔 내리기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "내 나눔" }));
    expect(screen.queryByRole("list", { name: "식구들의 나눔" })).toBeNull();
    expect(await screen.findByText(/이름과 함께 나눴어요/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "나눔 내리기" }));
    await waitFor(() => expect(calls("DELETE")).toHaveLength(1));
    expect(await screen.findByRole("button", { name: "내 나눔 작성하기" })).toBeInTheDocument();
  });

  it("나눌 것이 없으면 고르는 칸 없이 안내만 둔다", async () => {
    route({
      "GET /hoondok/auth/me": USER,
      "GET /hoondok/me/meditate/share": { share: null, show_name: false, is_hidden: false },
      "GET /hoondok/meditate/shares": { date: "2026-12-12", content_id: "c1", is_unlocked: true, count: 0, items: [] },
    });
    render(wrap(<MeditateShare contentId="c1" source={{ marked: [], find: null, act: null }} isRecorded />));
    fireEvent.click(await screen.findByRole("button", { name: "내 나눔" }));
    expect(await screen.findByText(/나눌 밑줄·발견·실천이 없어요/)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

function PrayerTest() {
  const [stage, setStage] = useState("prayer");
  const share = usePrayerShare("u1", "c1", SOURCE, stage === "prayer", stage === "saved", stage === "failed");
  return (
    <>
      {share.panel}
      <button
        type="button"
        disabled={share.invalid}
        onClick={() => {
          share.finish();
          setStage("waiting");
        }}
      >
        마침
      </button>
      <button type="button" onClick={() => setStage("saved")}>
        저장 성공
      </button>
      <button type="button" onClick={() => setStage("failed")}>
        저장 실패
      </button>
      {share.notice}
    </>
  );
}
describe("기도할 때 나눔 선택", () => {
  beforeEach(() =>
    route({
      "GET /hoondok/me/meditate/share": { share: null, show_name: false, is_hidden: false },
      "PUT /hoondok/me/meditate/share": { share: ITEM, show_name: false, is_hidden: false },
    }),
  );
  it.each(["저장 성공", "저장 실패"])("%s 후 동의한 내용만 한 번 나눈다", async (outcome) => {
    render(wrap(<PrayerTest />));
    const toggle = await screen.findByRole("checkbox", { name: /식구들과/ });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    const finish = screen.getByText("마침");
    expect(finish).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /발견/ }));
    expect(screen.getByRole("checkbox", { name: /이름 함께/ })).not.toBeChecked();
    fireEvent.click(finish);
    expect(calls("PUT")).toHaveLength(0);
    fireEvent.click(screen.getByText(outcome));
    if (outcome === "저장 실패") {
      await screen.findByText(/저장되지 않아/);
      fireEvent.click(screen.getByText("저장 성공"));
      expect(calls("PUT")).toHaveLength(0);
    } else {
      await waitFor(() => expect(calls("PUT")).toHaveLength(1));
      expect(JSON.parse(String(calls("PUT")[0][1]?.body))).toEqual({
        content_id: "c1",
        marked: [],
        find_text: SOURCE.find,
        act_text: "",
        show_name: false,
      });
    }
  });
  it("선택을 해제하면 이름과 내용 모두 폐기한다", async () => {
    render(wrap(<PrayerTest />));
    const toggle = await screen.findByRole("checkbox", { name: /식구들과/ });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("checkbox", { name: /실천/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /이름 함께/ }));
    fireEvent.click(toggle);
    fireEvent.click(screen.getByText("마침"));
    fireEvent.click(screen.getByText("저장 성공"));
    expect(calls("PUT")).toHaveLength(0);
  });
});
