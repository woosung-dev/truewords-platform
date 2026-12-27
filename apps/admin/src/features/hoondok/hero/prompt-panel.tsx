import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { HeroPromptInput, HeroPromptView } from "@truewords/api-client-ts/types";
import { Check, Copy, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { mutationErrorMessage } from "../api-errors";
import { heroAPI, promptsKey, setsKey, slotNames } from "./api";
import { blankPrompt, buildPrompt, promptMethods, styles } from "./prompts";
import { type Slot, slots } from "./schedule";
import { LoadError, StudioDialog } from "./studio-ui";

type Template = { id?: string; data: HeroPromptInput };
function newTemplate(method: "free" | "style"): Template {
  return { data: { ...blankPrompt, method, composition: "", dawn: "", day: "", dusk: "", night: "" } };
}

const area =
  "mt-1 w-full rounded-md border border-input px-3 py-2 text-base font-normal leading-relaxed focus-visible:outline-ring sm:text-sm";
export function PromptEditor({
  initial,
  viewer,
  close,
}: {
  initial: Template;
  viewer: boolean;
  close: (saved?: boolean) => void;
}) {
  const client = useQueryClient();
  const [data, setData] = useState(initial.data);
  const [mode, setMode] = useState<Slot | "all" | "style">("all");
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState(false);
  const method = data.method ?? "guided";
  const guided = method === "guided";
  const styleOnly = method === "style";
  const output = buildPrompt(data, mode);
  const complete = Boolean(
    data.title.trim() &&
      data.style.trim() &&
      (styleOnly || data.scene.trim()) &&
      (!guided || (data.composition.trim() && slots.every((slot) => data[slot].trim()))),
  );
  const canCopy = Boolean(
    data.style.trim() &&
      (styleOnly ||
        mode === "style" ||
        (data.scene.trim() &&
          (!guided ||
            (data.composition.trim() && (mode === "all" ? slots : [mode]).every((slot) => data[slot].trim()))))),
  );
  const save = useMutation({
    mutationFn: heroAPI.prompts.save,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: promptsKey });
      close(true);
    },
  });
  function change(key: Exclude<keyof HeroPromptInput, "method">, value: string) {
    setData((old) => ({ ...old, [key]: value }));
    setManual(false);
    setCopied("");
  }
  function field(
    name: string,
    key: Exclude<keyof HeroPromptInput, "method">,
    rows: number,
    max: number,
    placeholder?: string,
  ) {
    return (
      <label className="block text-sm font-medium">
        {name}
        <textarea
          className={area}
          rows={rows}
          value={data[key]}
          placeholder={placeholder}
          readOnly={viewer}
          maxLength={max}
          onChange={(e) => change(key, e.target.value)}
        />
      </label>
    );
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(output);
      setCopied(output);
      setManual(false);
    } catch {
      setManual(true);
    }
  }
  return (
    <StudioDialog
      title={viewer ? "프롬프트 보기" : initial.id ? "프롬프트 편집" : "새 프롬프트"}
      description={
        styleOnly
          ? "장소나 시간대를 지정하지 않고 화풍만 복사할 수 있습니다."
          : guided
            ? "화풍과 장면을 입력하고 완성된 요청문을 복사해 ChatGPT에 붙여 넣으세요."
            : "화풍과 요청문을 그대로 합쳐 복사합니다. 예시 속 장면과 소재는 바꿔 쓸 수 있습니다."
      }
      busy={save.isPending}
      dirty={JSON.stringify(initial.data) !== JSON.stringify(data)}
      onClose={() => close()}
      save={
        viewer
          ? undefined
          : {
              label: "프롬프트 저장",
              ready: complete,
              pending: save.isPending,
              run: () => save.mutate({ id: initial.id, data }),
            }
      }
      status={
        <>
          {!viewer && !complete && (
            <p role="status" className="mr-auto text-sm">
              빈칸을 모두 적어 주세요.
            </p>
          )}
          {save.isError && (
            <p role="alert" className="w-full text-sm">
              {mutationErrorMessage(save.error, "프롬프트를 저장하지 못했습니다.")}
            </p>
          )}
        </>
      }
    >
      <div className="grid items-start gap-6 md:grid-cols-[1.1fr_1fr]">
        <div className="min-w-0 space-y-4">
          <label className="block text-sm font-medium">
            프롬프트 이름
            <Input
              className="mt-1"
              placeholder="예) 여름 호숫가의 하루"
              value={data.title}
              maxLength={80}
              readOnly={viewer}
              onChange={(e) => change("title", e.target.value)}
            />
          </label>
          <div className="space-y-2">
            {!viewer && (
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(styles).map(([label, text]) => (
                  <Button
                    key={label}
                    size="sm"
                    variant={data.style === text ? "default" : "outline"}
                    aria-pressed={data.style === text}
                    onClick={() => change("style", text)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            )}
            {field("화풍", "style", guided ? 3 : 8, 4000)}
          </div>
          {method === "free" && field("요청문", "scene", 10, 4000, "그림의 수, 장면, 구도와 수정할 부분을 작성하세요.")}
          {guided && (
            <>
              {field(
                "장면",
                "scene",
                3,
                4000,
                "예) 호숫가 작은 선착장에 나란히 앉아 책을 읽는 가족. 멀리 낮은 산이 보인다.",
              )}
              {field("구도와 여백", "composition", 3, 2000)}
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-semibold">시간대별 빛과 분위기</summary>
                <div className="mt-3 space-y-2">
                  {slots.map((slot) => (
                    <div key={slot}>{field(slotNames[slot], slot, 2, 1000)}</div>
                  ))}
                </div>
              </details>
            </>
          )}
        </div>
        <aside className="min-w-0 space-y-3 rounded-xl bg-muted p-4 md:sticky md:top-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">GPT에 보낼 프롬프트</h3>
            {!styleOnly && (
              <div className="w-36">
                <NativeSelect
                  aria-label="복사할 내용"
                  value={mode}
                  onChange={(e) => {
                    const value = e.target.value;
                    setMode(value === "style" ? "style" : (slots.find((s) => s === value) ?? "all"));
                    setManual(false);
                    setCopied("");
                  }}
                >
                  <option value="all">{guided ? "하루 네 장" : "화풍과 요청문"}</option>
                  <option value="style">화풍만</option>
                  {guided &&
                    slots.map((s) => (
                      <option key={s} value={s}>
                        {slotNames[s]} 한 장
                      </option>
                    ))}
                </NativeSelect>
              </div>
            )}
          </div>
          <textarea
            className={cn(area, "h-64 resize-y bg-card md:h-[min(40dvh,24rem)]")}
            aria-label="완성된 프롬프트"
            readOnly
            value={output}
            onFocus={(e) => e.target.select()}
          />
          <Button className="w-full" disabled={!canCopy} onClick={copy}>
            {copied && copied === output ? (
              <>
                <Check />
                복사 완료
              </>
            ) : (
              <>
                <Copy />
                프롬프트 복사
              </>
            )}
          </Button>
          <a
            className="block text-center text-sm underline underline-offset-4"
            href="https://chatgpt.com/"
            target="_blank"
            rel="noopener noreferrer"
          >
            ChatGPT 열기 ↗
          </a>
          {manual && (
            <p role="status" className="text-sm">
              복사가 차단됐습니다. 위 요청문을 눌러 전체를 선택한 뒤 직접 복사하세요.
            </p>
          )}
          <p className="text-sm leading-relaxed text-muted-foreground">
            {styleOnly
              ? "복사한 화풍 뒤에 원하는 장면과 이미지 수를 덧붙이세요."
              : guided
                ? "생성한 그림은 시간대별 파일로 저장한 뒤 이미지 세트에 올리세요. 한 장씩 만들 때는 첫 그림을 참고 이미지로 함께 첨부하세요."
                : "수정 요청에는 원화를 함께 첨부하세요. 네 칸 원화는 시간대별로 나눈 뒤 업로드하세요."}
          </p>
        </aside>
      </div>
    </StudioDialog>
  );
}

export function PromptPanel({ viewer, createSet }: { viewer: boolean; createSet: (prompt: HeroPromptView) => void }) {
  const client = useQueryClient();
  const list = useQuery({ queryKey: promptsKey, queryFn: heroAPI.prompts.list });
  const [filter, setFilter] = useState("");
  const [edit, setEdit] = useState<Template>();
  const [search, setSearch] = useState("");
  const [message, notify] = useState("");
  const remove = useMutation({
    mutationFn: heroAPI.prompts.remove,
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: promptsKey }),
        client.invalidateQueries({ queryKey: setsKey }),
      ]);
      notify("프롬프트를 삭제했습니다.");
    },
  });
  const matches = list.data?.filter(
    (p) =>
      (!filter || (p.method ?? "guided") === filter) &&
      [p.title, p.style, p.scene].some((value) => value.includes(search.trim())),
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">제작 프롬프트</h2>
          <p className="text-sm text-muted-foreground">
            원하는 제작 방식을 열어 복사하세요. 예시를 유지하려면 복제한 뒤 수정하세요.
          </p>
        </div>
        {!viewer && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setEdit(newTemplate("style"))}>
              화풍만 저장
            </Button>
            <Button variant="outline" onClick={() => setEdit(newTemplate("free"))}>
              자유 작성
            </Button>
            <Button onClick={() => setEdit({ data: blankPrompt })}>
              <Plus />
              시간대별 작성
            </Button>
          </div>
        )}
      </div>
      {list.isError && <LoadError retry={() => list.refetch()} />}
      {list.isLoading && <p role="status">프롬프트를 불러오는 중…</p>}
      {remove.isError && <p role="alert">{mutationErrorMessage(remove.error, "삭제하지 못했습니다.")}</p>}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {list.data && list.data.length > 0 && (
        <div className="grid max-w-lg grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2">
          <NativeSelect aria-label="프롬프트 종류" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">전체 {list.data.length}개</option>
            {Object.entries(promptMethods).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </NativeSelect>
          <Input
            className="max-w-sm"
            aria-label="프롬프트 검색"
            placeholder="이름, 화풍, 장면으로 검색"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      )}
      {matches?.length === 0 && (
        <div className="rounded-xl border p-8 text-center text-muted-foreground">
          {list.data?.length
            ? "검색 결과가 없습니다."
            : viewer
              ? "저장된 프롬프트가 없습니다."
              : "시간대별 작성에서 수채화, 색연필, 과슈, 담채화 중 하나를 고르거나 직접 화풍을 작성해 보세요."}
        </div>
      )}
      <div className="grid gap-3 xl:grid-cols-2">
        {matches?.map(({ id, ...data }) => (
          <article key={id} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 sm:p-5">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="break-all font-semibold">{data.title}</h3>
              <span className="shrink-0 text-xs text-muted-foreground">{promptMethods[data.method ?? "guided"]}</span>
            </div>
            <p className="line-clamp-3 break-words text-sm text-muted-foreground">{data.scene || data.style}</p>
            <div className="mt-auto flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setEdit({ id, data })}>
                {viewer ? "보기 · 복사" : "편집 · 복사"}
              </Button>
              {!viewer && (
                <>
                  <Button
                    variant="outline"
                    onClick={() => setEdit({ data: { ...data, title: `${data.title.slice(0, 73)} 복사본` } })}
                  >
                    복제
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          `‘${data.title}’ 프롬프트를 삭제할까요? 세트와 편성은 유지되고 연결만 해제됩니다.`,
                        )
                      )
                        remove.mutate(id);
                    }}
                  >
                    삭제
                  </Button>
                  {data.method !== "style" && (
                    <Button className="sm:ml-auto" onClick={() => createSet({ id, ...data })}>
                      이 프롬프트로 세트 만들기
                    </Button>
                  )}
                </>
              )}
            </div>
          </article>
        ))}
      </div>
      {edit && (
        <PromptEditor
          initial={edit}
          viewer={viewer}
          close={(saved) => {
            setEdit(undefined);
            if (saved) {
              setSearch("");
              setFilter("");
              notify("프롬프트를 저장했습니다.");
            }
          }}
        />
      )}
    </div>
  );
}
