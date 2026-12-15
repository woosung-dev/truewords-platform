"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { renderToReactElement } from "@tiptap/static-renderer/pm/react";
import type { JSONContent } from "@tiptap/react";
import type { SummaryMediaResponse } from "@truewords/api-client-ts/types";
import { ImagePlus, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useState, useRef } from "react";
import { StatusBadge } from "@/components/status-badge";
import { AdminPageHeader } from "@/components/admin-page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { bookLabel } from "./book-label";
import { rightsAPI } from "@/features/hoondok/rights-api";
import { summariesAPI, type SummaryInput, type SummaryAdminResponse } from "./api";
import { SummaryEditor, summaryExtensions } from "./editor";
import { Field, message, normalizeStatus, STATUS, STATUS_TONE, STRONG_BADGE, statusClass } from "./shared";
import { SourcePicker } from "./source-picker";
import "./summaries.css";

type ImageKind = "concept" | "scene";
const KIND_LABEL: Record<ImageKind, string> = { concept: "개념 그림", scene: "장면 그림" };
const EMPTY: SummaryInput = {
  content_right_id: "",
  slug: "",
  group_title: "",
  position: undefined,
  title: "",
  lead: "",
  key_points: [""],
  body: {
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "쉽게 풀어 읽기" }],
      },
      { type: "paragraph" },
    ],
  },
  evidence: [],
  reflection_questions: [""],
  uncertainty: [],
  source: {
    edition: "",
    locator: "",
    text: "",
    sha256: "",
    chunk_ids: [],
    verified: false,
  },
  images: [],
};
function payload(value: SummaryInput): SummaryInput {
  return {
    content_right_id: value.content_right_id,
    slug: value.slug,
    group_title: value.group_title ?? "",
    position: value.position,
    title: value.title,
    lead: value.lead ?? "",
    key_points: value.key_points ?? [],
    body: value.body ?? EMPTY.body,
    body_version: value.body_version ?? 1,
    source_range_id: value.source_range_id,
    source_range_version: value.source_range_version,
    evidence: value.evidence ?? [],
    reflection_questions: value.reflection_questions ?? [],
    uncertainty: value.uncertainty ?? [],
    source: value.source ?? EMPTY.source,
    images: value.images ?? [],
    ...(value.generation ? { generation: value.generation } : {}),
    // 외부 AI 로 가져온 그림 프롬프트 — 저장할 때 빠지지 않게 그대로 돌려보낸다
    ...(value.image_plans ? { image_plans: value.image_plans } : {}),
  };
}
// 이 탭에서 작성한 임시 값만 복구한다. 손상된 저장 값은 무시한다.
function isStoredDraft(value: unknown): value is SummaryInput {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  const source = data.source as Record<string, unknown> | undefined;
  const body = data.body as Record<string, unknown> | undefined;
  return (
    ["content_right_id", "slug", "group_title", "title", "lead"].every((key) => typeof data[key] === "string") &&
    (data.position === undefined || (typeof data.position === "number" && Number.isFinite(data.position))) &&
    [data.key_points, data.reflection_questions, data.uncertainty].every(
      (list) => Array.isArray(list) && list.every((item) => typeof item === "string"),
    ) &&
    Array.isArray(data.evidence) &&
    !!body &&
    body.type === "doc" &&
    Array.isArray(body.content) &&
    !!source &&
    ["edition", "locator", "text", "sha256"].every((key) => typeof source[key] === "string") &&
    typeof source.verified === "boolean" &&
    Array.isArray(source.chunk_ids) &&
    source.chunk_ids.every((id) => typeof id === "string") &&
    Array.isArray(data.images) &&
    data.images.every(
      (image) =>
        image &&
        typeof image === "object" &&
        (image.kind === "concept" || image.kind === "scene") &&
        typeof image.asset_id === "string" &&
        typeof image.alt === "string" &&
        typeof image.caption === "string",
    )
  );
}
function isStoredRecord(value: unknown): value is SummaryAdminResponse {
  if (!isStoredDraft(value)) return false;
  const data = value as unknown as Record<string, unknown>;
  return (
    typeof data.id === "string" &&
    typeof data.version === "number" &&
    typeof data.review_status === "string" &&
    typeof data.published === "boolean" &&
    Array.isArray(data.assets) &&
    data.assets.every(
      (asset: unknown) =>
        !!asset &&
        typeof asset === "object" &&
        typeof (asset as Record<string, unknown>).id === "string" &&
        typeof (asset as Record<string, unknown>).url === "string",
    )
  );
}
function ListField({
  label,
  items,
  addLabel,
  onChange,
}: {
  label: string;
  items: string[];
  addLabel: string;
  onChange: (items: string[]) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      {items.map((item, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 편집 목록이지만 입력이 모두 제어라 값은 섞이지 않는다. 삭제·이동 때 포커스를 지키는 안정 id 는 상태 모양을 바꾸는 별도 작업
        <div className="flex gap-2" key={index}>
          <Input
            aria-label={`${label} ${index + 1}`}
            value={item}
            onChange={(e) => onChange(items.map((v, i) => (i === index ? e.target.value : v)))}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`${label} ${index + 1} 삭제`}
            onClick={() => onChange(items.filter((_, i) => i !== index))}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, ""])}>
        <Plus className="size-4" />
        {addLabel}
      </Button>
    </fieldset>
  );
}

export function SummaryEditPage({ id }: { id: string }) {
  const query = useQuery({
    queryKey: ["summary-admin", id],
    queryFn: () => summariesAPI.get(id),
  });
  if (query.isPending) return <p role="status">요약을 불러오고 있어요.</p>;
  if (query.isError)
    return (
      <div role="alert">
        <p>{message(query.error)}</p>
        <Button onClick={() => void query.refetch()}>다시 불러오기</Button>
      </div>
    );
  return <SummaryForm initial={query.data} />;
}

export function SummaryForm({ initial }: { initial?: SummaryAdminResponse }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const rights = useQuery({
    queryKey: ["hoondok", "content-rights"],
    queryFn: rightsAPI.list,
  });
  const [values, setValues] = useState<SummaryInput>(() => (initial ? payload(initial) : structuredClone(EMPTY)));
  const latestValues = useRef(values);
  useLayoutEffect(() => {
    latestValues.current = values;
  }, [values]);
  const [record, setRecord] = useState(initial);
  const recordRef = useRef(initial);
  const creatingForUpload = useRef<Promise<SummaryAdminResponse> | null>(null);

  const [assets, setAssets] = useState<SummaryMediaResponse[]>(initial?.assets ?? []);
  const [saved, setSaved] = useState(() => JSON.stringify(initial ? payload(initial) : EMPTY));
  const [working, setWorking] = useState(false);
  const [pendingUploads, setPendingUploads] = useState(0);
  const [openingEdit, setOpeningEdit] = useState(false);
  const busy = working || openingEdit || pendingUploads > 0;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [feedbackArea, setFeedbackArea] = useState<"save" | "settings" | "source" | "images">("save");
  const sourceButton = useRef<HTMLButtonElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const workspace = workspaceRef.current;
    const header = workspace?.querySelector<HTMLElement>(".summary-workspace-header");
    const actions = workspace?.querySelector<HTMLElement>(".summary-actions");
    if (!workspace || !header || !actions || typeof ResizeObserver === "undefined") return;
    // 좁은 화면의 헤더는 display: contents다. 오류·확대·줄바꿈 뒤에도 두 도구 모음이 겹치지 않게 한다.
    const observer = new ResizeObserver(() => {
      workspace.style.setProperty("--summary-action-height", `${header.offsetHeight || actions.offsetHeight}px`);
    });
    observer.observe(header);
    observer.observe(actions);
    return () => observer.disconnect();
  }, []);
  const [preview, setPreview] = useState(false);
  const [mobile, setMobile] = useState(true);
  const [previewKind, setPreviewKind] = useState<ImageKind>("concept");
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const recoveryKey =
    initial && record ? `truewords:summary-draft:${record.id}:${record.version}` : "truewords:summary-draft:new:0";
  const dirty = JSON.stringify(values) !== saved;
  const selectedRight = rights.data?.find((right) => right.id === values.content_right_id);
  // 근거 번호 이름은 서버가 경전 목차로 정한다 — 천성경 "말씀", 평화경 "문단"
  const unit = record?.paragraph_label ?? "말씀";
  const initialId = initial?.id;
  const initialVersion = initial?.version;
  const initialRightId = initial?.content_right_id;
  const initialSlug = initial?.slug;
  useEffect(() => {
    const key = `truewords:summary-draft:${initialId ?? "new"}:${initialVersion ?? 0}`;
    try {
      const stored = window.sessionStorage.getItem(key);
      let candidate: unknown = null;
      try {
        const parsed: unknown = stored ? JSON.parse(stored) : null;
        const envelope = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
        candidate = envelope?.values ?? parsed;
        const recoveredRecord = envelope?.record;
        if (!initialId && isStoredDraft(candidate) && isStoredRecord(recoveredRecord)) {
          recordRef.current = recoveredRecord;
          // 서버 렌더에는 없는 탭 저장소를 마운트 후 한 번 복구한다.
          // biome-ignore lint/nursery/useReactCompiler: 위 주석의 이유(마운트 후 탭 저장소 복구)
          setRecord(recoveredRecord);
          setAssets(recoveredRecord.assets);
          setSaved(JSON.stringify(payload(recoveredRecord)));
        }
      } catch {
        window.sessionStorage.removeItem(key);
      }
      if (
        isStoredDraft(candidate) &&
        (!initialId || (candidate.content_right_id === initialRightId && candidate.slug === initialSlug))
      ) {
        setValues(payload(candidate));

        setRecovered(true);
        setNotice("이 탭에서 작성하던 내용을 복구했습니다. 아직 서버에 저장하지 않은 내용입니다.");
      }
    } catch {
      setStorageUnavailable(true);
    }
    setRecoveryReady(true);
  }, [initialId, initialVersion, initialRightId, initialSlug]);
  useEffect(() => {
    if (!recoveryReady || storageUnavailable || openingEdit) return;
    try {
      if (dirty)
        window.sessionStorage.setItem(
          recoveryKey,
          JSON.stringify({ values: payload(values), record: record ? { ...record, assets } : undefined }),
        );
      else window.sessionStorage.removeItem(recoveryKey);
    } catch {
      // 외부 저장소의 실제 쓰기 실패를 표시하며 이후 쓰기 시도를 중단한다.
      // biome-ignore lint/nursery/useReactCompiler: 위 주석의 이유(외부 저장소 쓰기 실패 표시)
      setStorageUnavailable(true);
    }
  }, [values, record, assets, dirty, recoveryKey, recoveryReady, storageUnavailable, openingEdit]);
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    const navigate = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!target || target.getAttribute("href")?.startsWith("#")) return;
      if (!window.confirm("저장하지 않은 변경 내용이 있어요. 이 페이지에서 나갈까요?")) event.preventDefault();
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", navigate, true);
    };
  }, [dirty]);
  function patch<K extends keyof SummaryInput>(key: K, value: SummaryInput[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setNotice("");
  }
  function sourcePatch(key: string, value: string | string[] | boolean) {
    setValues((current) => ({
      ...current,
      source: {
        ...current.source,
        [key]: value,
        sha256: "",
        ...(key !== "verified" && key !== "note" ? { verified: false } : {}),
      },
    }));
  }
  function apply(result: SummaryAdminResponse) {
    const next = payload(result);
    // 서버가 정규화한 값 위에 요청 이후 변경한 필드만 이어 쓴다.
    const current = latestValues.current;
    const changes = Object.fromEntries(
      (Object.keys(current) as (keyof SummaryInput)[])
        .filter((key) => current[key] !== values[key])
        .map((key) => [key, current[key]]),
    );
    const merged: SummaryInput = { ...next, ...changes };
    try {
      window.sessionStorage.removeItem(recoveryKey);
    } catch {
      /* 저장 차단 환경에서도 서버 저장은 유지한다. */
    }

    recordRef.current = result;
    setRecord(result);
    setValues(merged);
    setSaved(JSON.stringify(next));
    setAssets(result.assets);
    queryClient.setQueryData(["summary-admin", result.id], result);
    void queryClient.invalidateQueries({ queryKey: ["summary-admin"] });
    return JSON.stringify(merged) === JSON.stringify(next) ? null : merged;
  }
  async function save() {
    if (busy) return;
    setFeedbackArea("save");
    setNotice("");
    if (!values.content_right_id) {
      setFeedbackArea("source");
      sourceButton.current?.focus();
      setError("말씀 선택·변경에서 연결할 원문 범위를 먼저 선택해 주세요.");
      return;
    }
    setWorking(true);
    setError("");
    try {
      const data = payload(values);
      const result = record
        ? await summariesAPI.update(record.id, {
            ...data,
            version: record.version,
          })
        : await summariesAPI.create(data);
      const unsaved = apply(result);
      setNotice(
        unsaved ? "초안을 저장했습니다. 저장 중에 수정한 내용은 다음 저장에 반영됩니다." : "초안을 저장했습니다.",
      );
      if (!initial) {
        if (unsaved) {
          try {
            // 새 글 폼이 편집 주소에서 다시 마운트될 때 이 개정의 후속 입력을 복구한다.
            window.sessionStorage.setItem(
              `truewords:summary-draft:${result.id}:${result.version}`,
              JSON.stringify({ values: unsaved }),
            );
          } catch {
            setStorageUnavailable(true);
            return;
          }
        }
        setOpeningEdit(true);
        router.replace(`/hoondok/summaries/${result.id}/edit`);
      }
    } catch (cause) {
      setError(message(cause));
    } finally {
      setWorking(false);
    }
  }
  async function action(actionName: "request_review" | "return_to_draft" | "publish" | "withdraw") {
    if (!record || dirty || busy) return;
    if (
      actionName === "withdraw" &&
      !window.confirm("이 요약을 내릴까요? 사용자 화면에서 요약과 그림을 볼 수 없게 됩니다.")
    )
      return;
    setFeedbackArea("settings");
    setWorking(true);
    setError("");
    setNotice("");
    try {
      apply(
        await summariesAPI.action(record.id, {
          action: actionName,
          version: record.version,
        }),
      );
      setNotice(
        {
          request_review: "검수를 요청했습니다.",
          return_to_draft: "초안으로 되돌렸습니다.",
          publish: "요약을 공개했습니다.",
          withdraw: "요약을 내렸습니다.",
        }[actionName],
      );
    } catch (cause) {
      setError(message(cause));
    } finally {
      setWorking(false);
    }
  }
  async function remove() {
    if (!record || busy) return;
    if (!window.confirm("이 요약을 삭제할까요? 작업본·공개 기록·올린 그림이 모두 지워지고 되돌릴 수 없어요.")) return;
    setFeedbackArea("settings");
    setWorking(true);
    setError("");
    try {
      await summariesAPI.remove(record.id, record.version);
      void queryClient.invalidateQueries({ queryKey: ["summary-admin"] });
      router.replace("/hoondok/summaries");
    } catch (cause) {
      setError(message(cause));
      setWorking(false);
    }
  }
  async function copyPrompt(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setFeedbackArea("images");
      setNotice("그림 프롬프트를 복사했어요. 이미지 AI에 붙여넣어 그림을 만든 뒤 여기에 올려 주세요.");
    } catch {
      setError("복사하지 못했어요. 프롬프트 글을 직접 선택해 복사해 주세요.");
    }
  }
  async function createImageDraft() {
    const created = await summariesAPI.create(payload(values));
    recordRef.current = created;
    setRecord(created);
    setSaved(JSON.stringify(payload(created)));
    // 최초 업로드 도중 입력한 내용은 유지하고 발급된 식별값만 반영한다.
    setValues((current) => ({
      ...current,
      slug: created.slug,
      position: current.position === values.position ? created.position : current.position,
    }));
    return created;
  }
  async function uploadAsset(file: File): Promise<SummaryMediaResponse> {
    if (working || openingEdit) throw new Error("현재 작업이 끝난 뒤 이미지를 올려 주세요.");
    if (!recordRef.current && (!values.content_right_id || !values.title.trim())) {
      throw new Error("말씀과 제목을 먼저 선택해 주세요.");
    }
    setPendingUploads((count) => count + 1);
    try {
      let target = recordRef.current;
      if (!target) {
        // 본문에서 여러 파일을 선택하면 편집기가 동시에 업로드한다.
        creatingForUpload.current ??= createImageDraft().finally(() => {
          creatingForUpload.current = null;
        });
        target = await creatingForUpload.current;
      }
      const asset = await summariesAPI.upload(target.id, file);
      setAssets((current) => (current.some((a) => a.id === asset.id) ? current : [...current, asset]));
      return asset;
    } finally {
      setPendingUploads((count) => count - 1);
    }
  }
  async function uploadImage(kind: ImageKind, file: File) {
    setFeedbackArea("images");
    setError("");
    try {
      const asset = await uploadAsset(file);
      setValues((current) => {
        const previous = (current.images ?? []).find((image) => image.kind === kind);
        // 처음 올리는 그림은 외부 AI 가 미리 쓴 대체 텍스트·캡션으로 채운다
        const plan = (current.image_plans ?? []).find((item) => item.kind === kind);
        return {
          ...current,
          images: [
            ...(current.images ?? []).filter((image) => image.kind !== kind),
            {
              kind,
              asset_id: asset.id,
              alt: previous?.alt ?? plan?.alt ?? "",
              caption: previous?.caption ?? plan?.caption ?? "",
            },
          ],
        };
      });
      setNotice(`${KIND_LABEL[kind]}을 바꿨습니다. 대체 텍스트를 확인한 뒤 초안을 저장해 주세요.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : message(cause));
    }
  }
  function patchImage(kind: ImageKind, key: "alt" | "caption", value: string) {
    patch(
      "images",
      (values.images ?? []).map((image) => (image.kind === kind ? { ...image, [key]: value } : image)),
    );
  }
  const images = values.images ?? [];
  const plan = (kind: ImageKind) => (values.image_plans ?? []).find((item) => item.kind === kind && item.prompt);
  const imageUrl = (kind: ImageKind) => {
    const image = images.find((item) => item.kind === kind);
    return image ? assets.find((asset) => asset.id === image.asset_id)?.url : undefined;
  };
  const previewImage = images.find((image) => image.kind === previewKind);
  const previewUrl = imageUrl(previewKind);
  const evidence = values.evidence ?? [];
  const status = record ? normalizeStatus(record.review_status) : null;
  const body = values.body as JSONContent;
  const feedback = (
    <>
      {error && (
        <p role="alert" className="mt-4 text-sm leading-6 text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 text-sm leading-6">
          {notice}
        </p>
      )}
    </>
  );
  return (
    <div className="page-wide summary-workspace" ref={workspaceRef}>
      <div className="summary-workspace-header">
        <AdminPageHeader
          title={record ? "요약 편집" : "새 요약 작성"}
          actions={
            <>
              <Link href="/hoondok/summaries" className={buttonVariants({ variant: "ghost" })}>
                요약 목록
              </Link>
              <Button variant="outline" onClick={() => setPreview(true)}>
                미리보기
              </Button>
            </>
          }
        />
        <div className="summary-actions">
          <nav aria-label="편집 화면 바로가기" className="flex items-center gap-1 xl:hidden">
            <a href="#summary-body">본문</a>
            <a href="#summary-settings">게시 설정</a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {dirty && <span className="text-xs font-medium text-muted-foreground">미저장</span>}
            <Button form="summary-form" type="submit" disabled={busy}>
              {openingEdit
                ? "편집 화면 여는 중…"
                : pendingUploads > 0
                  ? "그림 업로드 중…"
                  : working
                    ? "처리 중…"
                    : "초안 저장"}
            </Button>
          </div>
          {feedbackArea === "save" && (error || notice) && <div className="summary-save-feedback">{feedback}</div>}
        </div>
      </div>
      <form
        id="summary-form"
        inert={openingEdit}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        className="summary-editor-workspace summary-d-grid"
      >
        <div className="summary-d-document">
          <section className="summary-source-chip" aria-label="연결된 말씀">
            <div>
              <span className="text-xs text-muted-foreground">연결된 말씀</span>
              <p className="mt-1 font-medium">
                {selectedRight?.work_title || (values.source?.locator ? "선택한 말씀" : "아직 선택하지 않았어요")}
                {values.source?.locator ? ` / ${values.source.locator}` : ""}
              </p>
              {values.source?.text && (
                <p className="mt-2 line-clamp-2 text-xs leading-6 text-muted-foreground">{values.source.text}</p>
              )}
            </div>
            <SourcePicker
              triggerRef={sourceButton}
              descriptionId={feedbackArea === "source" && error ? "summary-source-feedback" : undefined}
              contentRightId={values.content_right_id || undefined}
              lockBook={Boolean(record) || busy}
              onApply={(range) => {
                setFeedbackArea("source");
                setError("");
                if (record && range.content_right_id !== record.content_right_id) {
                  setError("작성 중인 책 안에서 말씀을 선택해 주세요.");
                  return;
                }
                setValues((current) => ({
                  ...current,
                  content_right_id: range.content_right_id,
                  source: range.source,
                  source_range_id: range.id,
                  source_range_version: range.version,
                  group_title: range.group_title || current.group_title,
                  title: current.title || range.title,
                }));
                setNotice("선택한 말씀 범위를 연결했습니다. 내용을 확인한 뒤 초안을 저장해 주세요.");
              }}
            />
            {feedbackArea === "source" && (error || notice) && <div id="summary-source-feedback">{feedback}</div>}
          </section>
          <label className="mb-2 block text-sm font-medium" htmlFor="summary-title">
            제목
          </label>
          <textarea
            rows={2}
            id="summary-title"
            className="summary-d-title"
            required
            maxLength={200}
            value={values.title}
            placeholder="제목을 입력해 주세요"
            onChange={(e) => patch("title", e.target.value)}
          />
          <label className="mt-4 block text-sm font-medium" htmlFor="summary-lead">
            핵심 한 줄
          </label>
          <textarea
            id="summary-lead"
            className="summary-d-lead"
            value={values.lead ?? ""}
            rows={2}
            placeholder="이 요약의 핵심을 한 줄로 적어 주세요"
            onChange={(e) => patch("lead", e.target.value)}
          />
          <section className="summary-editor-section space-y-4" aria-label="요점">
            <ListField
              label="요점"
              items={values.key_points ?? []}
              addLabel="요점 추가"
              onChange={(items) => patch("key_points", items)}
            />
          </section>
          <h2 className="mb-2 text-sm font-medium">상세 해설</h2>
          <SummaryEditor
            key={`${initialId ?? "new"}-${recovered}`}
            content={body}
            assets={assets}
            onUpload={uploadAsset}
            onChange={(next) => {
              patch("body", next);
              patch("body_version", 2);
            }}
          />
          <section className="summary-d-carousel" aria-label="그림">
            <h2 className="font-semibold">그림</h2>
            <p className="mt-2 text-xs leading-6 text-muted-foreground">
              개념 그림과 장면 그림을 한 장씩 둡니다. 공개하려면 두 장 모두 대체 텍스트가 필요해요.
            </p>
            <div className="summary-d-cards">
              {(["concept", "scene"] as const).map((kind) => {
                const image = images.find((item) => item.kind === kind);
                const url = imageUrl(kind);
                return (
                  <div className="summary-d-card" key={kind}>
                    <h3 className="text-sm font-medium">{KIND_LABEL[kind]}</h3>
                    {url && (
                      <Image
                        unoptimized
                        width={600}
                        height={400}
                        src={url}
                        alt={image?.alt || `${KIND_LABEL[kind]} 미리보기`}
                      />
                    )}
                    <label className="summary-upload-button max-md:min-h-11">
                      <ImagePlus className="size-4" />
                      {image ? "그림 교체" : "그림 올리기"}
                      <input
                        className="sr-only"
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={busy}
                        aria-label={`${KIND_LABEL[kind]} 업로드`}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) void uploadImage(kind, file);
                        }}
                      />
                    </label>
                    {plan(kind) && (
                      <details className="summary-image-plan">
                        <summary className="max-md:min-h-11 max-md:content-center">{KIND_LABEL[kind]} 프롬프트</summary>
                        <pre className="summary-image-plan-text">{plan(kind)?.prompt}</pre>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void copyPrompt(plan(kind)?.prompt ?? "")}
                        >
                          {KIND_LABEL[kind]} 프롬프트 복사
                        </Button>
                      </details>
                    )}
                    {image && (
                      <>
                        <Field label={`${KIND_LABEL[kind]} 대체 텍스트`}>
                          <Input value={image.alt ?? ""} onChange={(e) => patchImage(kind, "alt", e.target.value)} />
                        </Field>
                        <Field label={`${KIND_LABEL[kind]} 캡션`}>
                          <textarea
                            className="summary-textarea"
                            rows={2}
                            value={image.caption ?? ""}
                            onChange={(e) => patchImage(kind, "caption", e.target.value)}
                          />
                        </Field>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            {feedbackArea === "images" && feedback}
          </section>
          <section className="summary-editor-section space-y-4" aria-label="근거 확인하기">
            <h2 className="font-semibold">근거 확인하기</h2>
            <p className="text-xs leading-6 text-muted-foreground">요약 문장마다 원문 {unit} 번호 범위를 적어요.</p>
            {evidence.map((item, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 편집 목록이지만 입력이 모두 제어라 값은 섞이지 않는다. 삭제·이동 때 포커스를 지키는 안정 id 는 상태 모양을 바꾸는 별도 작업
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_80px_80px_auto]" key={index}>
                <Input
                  aria-label={`근거 ${index + 1} 문장`}
                  value={item.claim}
                  onChange={(e) =>
                    patch(
                      "evidence",
                      evidence.map((v, i) => (i === index ? { ...v, claim: e.target.value } : v)),
                    )
                  }
                />
                {(["from", "to"] as const).map((key) => (
                  <Input
                    key={key}
                    type="number"
                    min={1}
                    aria-label={`근거 ${index + 1} ${key === "from" ? "시작" : "끝"} ${unit} 번호`}
                    value={item[key]}
                    onChange={(e) =>
                      patch(
                        "evidence",
                        evidence.map((v, i) =>
                          i !== index
                            ? v
                            : key === "from"
                              ? // 시작 말씀이 바뀌면 연결한 단락도 맞지 않는다 — 장 첫머리 링크로 돌아간다.
                                { ...v, from: Number(e.target.value), chunk_index: null, chunk_id: null }
                              : { ...v, to: Number(e.target.value) },
                        ),
                      )
                    }
                  />
                ))}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`근거 ${index + 1} 삭제`}
                  onClick={() =>
                    patch(
                      "evidence",
                      evidence.filter((_, i) => i !== index),
                    )
                  }
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => patch("evidence", [...evidence, { claim: "", from: 1, to: 1 }])}
            >
              <Plus className="size-4" />
              근거 추가
            </Button>
          </section>
          <section className="summary-editor-section">
            <ListField
              label="되새길 물음"
              items={values.reflection_questions ?? []}
              addLabel="물음 추가"
              onChange={(items) => patch("reflection_questions", items)}
            />
          </section>
          <section className="summary-editor-section space-y-3" aria-label="확인 필요 (관리자 전용)">
            <ListField
              label="확인 필요 (관리자 전용)"
              items={values.uncertainty ?? []}
              addLabel="확인 사항 추가"
              onChange={(items) => patch("uncertainty", items)}
            />
            {values.generation && (
              <p className="text-xs leading-6 text-muted-foreground">
                생성 기록(관리자 전용): {values.generation.text_model || "모델 미기록"} · 글 점수{" "}
                {values.generation.text_score ?? 0} · 글 {values.generation.text_rounds ?? 0}회 · 그림 점수{" "}
                {Object.entries(values.generation.image_scores ?? {})
                  .map(([kind, score]) => `${KIND_LABEL[kind as ImageKind] ?? kind} ${score}`)
                  .join(", ") || "없음"}
              </p>
            )}
          </section>
        </div>
        <aside id="summary-settings" tabIndex={-1} className="summary-d-settings" aria-label="게시글 설정">
          <h2 className="text-lg font-semibold">게시글 설정</h2>
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <StatusBadge tone={status ? STATUS_TONE[status] : "neutral"} className={statusClass(status)}>
              {status ? STATUS[status] : "새 초안"}
            </StatusBadge>
            {record?.published && status !== "published" && (
              <StatusBadge tone="neutral" className={STRONG_BADGE}>
                이전 공개본 공개 중
              </StatusBadge>
            )}
          </div>
          <p className="mt-4 text-xs leading-6 text-muted-foreground">
            {selectedRight && selectedRight.status !== "allowed"
              ? "이 책은 공개 권한을 확인해야 합니다."
              : values.source?.text
                ? "말씀 범위가 연결되어 있습니다."
                : values.source?.locator
                  ? "원문 위치가 기록되어 있습니다."
                  : "목차에서 사용할 말씀 범위를 선택해 주세요."}
          </p>
          {/* 가져온 요약은 원문 사본 없이 판본·위치·말씀 번호만 가진다(콘텐츠 계약). */}
          {!values.source?.text && values.source?.locator && (
            <p className="mt-2 text-xs leading-6">
              {[values.source.edition, values.source.locator].filter(Boolean).join(" / ")}
              {values.source.paragraph_from != null &&
                ` (${unit} ${values.source.paragraph_from}–${values.source.paragraph_to ?? values.source.paragraph_from})`}
            </p>
          )}
          {values.source?.text && (
            <details className="summary-source-review">
              <summary className="max-md:min-h-11 max-md:content-center">연결한 원문 확인</summary>
              <p className="mt-3 text-xs text-muted-foreground">
                {values.source.edition} / {values.source.locator}
              </p>
              <div className="summary-source-review-text">{values.source.text}</div>
              <label className="mt-3 flex items-start gap-2 text-xs leading-6 max-md:min-h-11 max-md:items-center">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 md:mt-1"
                  checked={values.source.verified ?? false}
                  onChange={(e) => sourcePatch("verified", e.target.checked)}
                />
                선택한 범위와 원문을 대조했습니다.
              </label>
            </details>
          )}
          {record && (
            <div className="mt-5 grid gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy || dirty || status !== "draft"}
                onClick={() => void action("request_review")}
              >
                검수 요청
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || dirty || status !== "review"}
                onClick={() => void action("return_to_draft")}
              >
                초안으로 되돌리기
              </Button>
              <Button
                type="button"
                disabled={busy || dirty || (status !== "review" && status !== "withdrawn")}
                onClick={() => void action("publish")}
              >
                {status === "withdrawn" ? "다시 공개하기" : "공개하기"}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={busy || dirty || !record.published}
                onClick={() => void action("withdraw")}
              >
                내리기
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                disabled={busy || dirty || record.published}
                title={record.published ? "공개 중인 요약은 먼저 내린 뒤 삭제할 수 있어요" : undefined}
                onClick={() => void remove()}
              >
                요약 삭제
              </Button>
            </div>
          )}
          <details className="summary-d-meta">
            <summary className="max-md:min-h-11 max-md:content-center">표시 위치와 검수 메모</summary>
            <div className="mt-4 space-y-4">
              <Field label="책">
                <NativeSelect
                  disabled={Boolean(record) || busy}
                  value={values.content_right_id}
                  onChange={(e) => patch("content_right_id", e.target.value)}
                >
                  <option value="">책 선택</option>
                  {rights.data?.map((right) => (
                    <option key={right.id} value={right.id}>
                      {bookLabel(right.work_title, right.volume)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="그룹·목차">
                <Input value={values.group_title ?? ""} onChange={(e) => patch("group_title", e.target.value)} />
              </Field>
              <Field label="순서">
                <Input
                  type="number"
                  min={1}
                  value={values.position ?? ""}
                  placeholder="자동 배정"
                  onChange={(e) => patch("position", e.target.value ? Number(e.target.value) : undefined)}
                />
              </Field>
              <Field label="검수 메모 (관리자 전용)">
                <textarea
                  className="summary-textarea"
                  value={values.source?.note ?? ""}
                  onChange={(e) => sourcePatch("note", e.target.value)}
                />
              </Field>
            </div>
          </details>
          {rights.isError && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              책 목록을 불러오지 못했습니다.{" "}
              <button type="button" className="underline" onClick={() => void rights.refetch()}>
                다시 불러오기
              </button>
            </p>
          )}
          {dirty && (
            <p className="mt-4 text-xs leading-6 text-muted-foreground">
              저장하지 않은 변경 내용이 있습니다. 검수·공개 전에 초안을 저장해 주세요.
            </p>
          )}
          {storageUnavailable && (
            <p className="mt-3 text-xs text-muted-foreground">
              이 브라우저에서는 임시 보관을 사용할 수 없습니다. 이동하기 전에 초안을 저장해 주세요.
            </p>
          )}
          {feedbackArea === "settings" && feedback}
        </aside>
      </form>
      <Dialog.Root open={preview} onOpenChange={setPreview}>
        {preview && (
          <DialogContent className="max-h-[90vh] max-w-6xl overflow-y-auto p-4 sm:p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <Dialog.Title className="font-semibold">서비스 화면 미리보기</Dialog.Title>
                <Dialog.Description className="mt-1 text-xs text-muted-foreground">
                  편집 중인 내용을 보여줍니다. 공개된 화면이 아닙니다.
                </Dialog.Description>
              </div>
              <div className="flex gap-2">
                <Button aria-pressed={mobile} variant={mobile ? "default" : "outline"} onClick={() => setMobile(true)}>
                  모바일
                </Button>
                <Button
                  aria-pressed={!mobile}
                  variant={!mobile ? "default" : "outline"}
                  onClick={() => setMobile(false)}
                >
                  PC
                </Button>
                <Dialog.Close render={<Button variant="ghost" />}>닫기</Dialog.Close>
              </div>
            </div>
            <article className="summary-preview" data-mobile={mobile}>
              <div className="summary-preview-content">
                <p className="mb-4 text-xs text-muted-foreground">
                  {[selectedRight?.work_title ?? "말씀", values.group_title].filter(Boolean).join(" / ")}
                </p>
                <h2 className="mb-7 text-3xl leading-snug font-semibold">{values.title || "요약 제목"}</h2>
                <p className="mb-6 text-xl leading-8 font-medium">{values.lead}</p>
                {values.key_points?.some(Boolean) && (
                  <ul className="mb-7 list-disc space-y-2 pl-5 text-sm leading-7">
                    {values.key_points.filter(Boolean).map((p, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: 미리보기용 읽기 전용 목록이라 순서가 바뀌지 않고, 같은 문장이 겹칠 수 있다
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                )}
                <div className="mb-3 flex gap-2">
                  {(["concept", "scene"] as const).map((kind) => (
                    <Button
                      key={kind}
                      variant={previewKind === kind ? "default" : "outline"}
                      aria-pressed={previewKind === kind}
                      onClick={() => setPreviewKind(kind)}
                    >
                      {KIND_LABEL[kind]}
                    </Button>
                  ))}
                </div>
                {previewUrl ? (
                  <Image
                    unoptimized
                    width={800}
                    height={533}
                    src={previewUrl}
                    loading="eager"
                    alt={previewImage?.alt ?? ""}
                    className="aspect-[3/2] w-full rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex aspect-[3/2] items-center justify-center rounded-lg bg-muted text-sm text-muted-foreground">
                    {KIND_LABEL[previewKind]}을 올려 주세요
                  </div>
                )}
                <p className="mt-2 mb-7 text-sm text-muted-foreground">{previewImage?.caption}</p>
                <div className="summary-prose">
                  {renderToReactElement({
                    extensions: summaryExtensions((assetId) => assets.find((a) => a.id === assetId)?.url),
                    content: body,
                  })}
                </div>
                {evidence.length > 0 && (
                  <section className="mt-8 border-t pt-5">
                    <h3 className="font-semibold">근거 확인하기</h3>
                    <ul className="mt-3 space-y-2 text-sm leading-7">
                      {evidence.map((item, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: 미리보기용 읽기 전용 목록이라 순서가 바뀌지 않고, 같은 문장이 겹칠 수 있다
                        <li key={i}>
                          {item.claim} — {unit} {item.from}
                          {item.to !== item.from ? `–${item.to}` : ""}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {values.reflection_questions?.some(Boolean) && (
                  <section className="mt-8 border-t pt-5">
                    <h3 className="font-semibold">되새길 물음</h3>
                    <ul className="mt-3 space-y-2 leading-8">
                      {values.reflection_questions.filter(Boolean).map((q, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: 미리보기용 읽기 전용 목록이라 순서가 바뀌지 않고, 같은 문장이 겹칠 수 있다
                        <li key={i}>{q}</li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            </article>
          </DialogContent>
        )}
      </Dialog.Root>
    </div>
  );
}
