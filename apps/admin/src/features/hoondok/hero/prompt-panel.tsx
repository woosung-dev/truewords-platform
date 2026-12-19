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
import { blankPrompt, buildPrompt, styles } from "./prompts";
import { type Slot, slots } from "./schedule";
import { LoadError, StudioDialog } from "./studio-ui";

type Template = { id?: string; data: HeroPromptInput };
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
  const output = buildPrompt(data, mode);
  const complete = Boolean(
    data.title.trim() &&
      data.scene.trim() &&
      data.style.trim() &&
      data.composition.trim() &&
      slots.every((slot) => data[slot].trim()),
  );
  const save = useMutation({
    mutationFn: heroAPI.prompts.save,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: promptsKey });
      close(true);
    },
  });
  function change(key: keyof HeroPromptInput, value: string) {
    setData((old) => ({ ...old, [key]: value }));
    setManual(false);
    setCopied("");
  }
  function field(name: string, key: keyof HeroPromptInput, rows: number, max: number, placeholder?: string) {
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
      description="화풍과 장면을 입력하고 완성된 요청문을 복사해 ChatGPT에 붙여 넣으세요."
      busy={save.isPending}
      dirty={JSON.stringify(initial.data) !== JSON.stringify(data)}
      onClose={() => close()}
      footer={
        <>
          {save.isError && (
            <p role="alert" className="order-first w-full text-sm">
              {mutationErrorMessage(save.error, "프롬프트를 저장하지 못했습니다.")}
            </p>
          )}
          {!viewer && (
            <Button disabled={!complete || save.isPending} onClick={() => save.mutate({ id: initial.id, data })}>
              {save.isPending ? "저장 중…" : "프롬프트 저장"}
            </Button>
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
            {field("화풍", "style", 3, 4000)}
          </div>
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
        </div>
        <aside className="min-w-0 space-y-3 rounded-xl bg-muted p-4 md:sticky md:top-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">GPT에 보낼 프롬프트</h3>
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
                <option value="all">하루 네 장</option>
                <option value="style">화풍만</option>
                {slots.map((s) => (
                  <option key={s} value={s}>
                    {slotNames[s]} 한 장
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          <textarea
            className={cn(area, "h-64 resize-y bg-card md:h-[min(40dvh,24rem)]")}
            aria-label="완성된 프롬프트"
            readOnly
            value={output}
            onFocus={(e) => e.target.select()}
          />
          <Button
            className="w-full"
            disabled={
              !data.style.trim() ||
              (mode !== "style" &&
                (!data.scene.trim() ||
                  !data.composition.trim() ||
                  !(mode === "all" ? slots : [mode]).every((s) => data[s].trim())))
            }
            onClick={copy}
          >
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
            생성한 그림은 시간대별 파일로 저장한 뒤 이미지 세트에 올리세요. 한 장씩 만들 때는 첫 그림을 참고 이미지로
            함께 첨부하세요.
          </p>
        </aside>
      </div>
    </StudioDialog>
  );
}

export function PromptPanel({ viewer, createSet }: { viewer: boolean; createSet: (prompt: HeroPromptView) => void }) {
  const client = useQueryClient();
  const list = useQuery({ queryKey: promptsKey, queryFn: heroAPI.prompts.list });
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
  const matches = list.data?.filter((p) => [p.title, p.style, p.scene].some((value) => value.includes(search.trim())));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">제작 프롬프트</h2>
          <p className="text-sm text-muted-foreground">
            화풍과 장면을 저장해 두고, 하루 네 장 또는 한 시간대의 요청문을 복사하세요.
          </p>
        </div>
        {!viewer && (
          <Button onClick={() => setEdit({ data: blankPrompt })}>
            <Plus />새 프롬프트
          </Button>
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
        <Input
          className="max-w-sm"
          aria-label="프롬프트 검색"
          placeholder="이름, 화풍, 장면으로 검색"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}
      {matches?.length === 0 && (
        <div className="rounded-xl border p-8 text-center text-muted-foreground">
          {list.data?.length
            ? "검색 결과가 없습니다."
            : viewer
              ? "저장된 프롬프트가 없습니다."
              : "새 프롬프트에서 수채화, 색연필, 과슈, 담채화 중 하나를 고르거나 직접 화풍을 작성해 보세요."}
        </div>
      )}
      {matches?.map(({ id, ...data }) => (
        <article key={id} className="space-y-3 rounded-xl border bg-card p-4 sm:p-5">
          <h3 className="break-words font-semibold">{data.title}</h3>
          <p className="line-clamp-2 break-words text-sm">{data.scene}</p>
          <p className="line-clamp-2 break-words text-sm text-muted-foreground">{data.style}</p>
          <div className="flex flex-wrap gap-2">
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
                      window.confirm(`‘${data.title}’ 프롬프트를 삭제할까요? 세트와 편성은 유지되고 연결만 해제됩니다.`)
                    )
                      remove.mutate(id);
                  }}
                >
                  삭제
                </Button>
                <Button className="sm:ml-auto" onClick={() => createSet({ id, ...data })}>
                  이 프롬프트로 세트 만들기
                </Button>
              </>
            )}
          </div>
        </article>
      ))}
      {edit && (
        <PromptEditor
          initial={edit}
          viewer={viewer}
          close={(saved) => {
            setEdit(undefined);
            if (saved) {
              setSearch("");
              notify("프롬프트를 저장했습니다.");
            }
          }}
        />
      )}
    </div>
  );
}
