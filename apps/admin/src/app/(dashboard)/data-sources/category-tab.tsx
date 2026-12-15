"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, FolderOpen, Pencil, Plus, Power, Tag, Trash2, X } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { toast } from "sonner";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { dataAPI, dataSourceCategoryAPI } from "@/features/data-source/api";
import { getCategoryColors } from "@/features/data-source/category-colors";
import DeleteConfirmDialog, { type DeleteTarget } from "@/features/data-source/components/delete-confirm-dialog";
import VolumeTransferSheet from "@/features/data-source/components/volume-transfer-sheet";
import {
  categoriesQuery as categoriesQueryOptions,
  ingestStatusQuery,
  invalidateVolumeQueries,
  useAllVolumes,
  useCategoryStats,
  useDataSourceCategories,
  useRemoveVolumeTag,
} from "@/features/data-source/hooks";
import type { CategoryDocumentStats, DataSourceCategory } from "@/features/data-source/types";

const COLOR_OPTIONS = [
  { key: "indigo", label: "인디고" },
  { key: "violet", label: "바이올렛" },
  { key: "blue", label: "블루" },
  { key: "emerald", label: "에메랄드" },
  { key: "amber", label: "앰버" },
  { key: "rose", label: "로즈" },
  { key: "slate", label: "슬레이트" },
] as const;

interface FormState {
  key: string;
  name: string;
  description: string;
  color: string;
  is_active: boolean;
}

const EMPTY_FORM: FormState = {
  key: "",
  name: "",
  description: "",
  color: "indigo",
  is_active: true,
};

export default function CategoryTab() {
  const queryClient = useQueryClient();
  const categoriesQuery = useDataSourceCategories();
  const { data: categories = [], isLoading } = categoriesQuery;
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<DataSourceCategory | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const statsQuery = useCategoryStats();
  const { data: categoryStats, isLoading: statsLoading } = statsQuery;
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const removeTagMutation = useRemoveVolumeTag();

  // Transfer Sheet 상태
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState<{
    key: string | null;
    name: string;
    color?: string;
  } | null>(null);

  // 미분류 volume 계산을 위한 allVolumes
  const { data: allVolumes = [] } = useAllVolumes();

  // ADR-30 Phase 3 — volume 영구 삭제 다이얼로그 상태
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    targets: DeleteTarget[];
    busy: boolean;
  }>({ open: false, targets: [], busy: false });

  const volumeChunkLookup = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of allVolumes) map.set(v.volume, v.chunk_count);
    return map;
  }, [allVolumes]);

  const volumeSourcesLookup = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const v of allVolumes) map.set(v.volume, v.sources ?? []);
    return map;
  }, [allVolumes]);

  const openDeleteSingle = (volume: string) => {
    setDeleteDialog({
      open: true,
      targets: [
        {
          volume,
          sources: volumeSourcesLookup.get(volume) ?? [],
          chunkCount: volumeChunkLookup.get(volume) ?? 0,
        },
      ],
      busy: false,
    });
  };

  const handleDeleteConfirm = async () => {
    const { targets } = deleteDialog;
    if (targets.length === 0) return;
    setDeleteDialog((prev) => ({ ...prev, busy: true }));
    try {
      let totalChunks = 0;
      let totalSkipped = 0;
      if (targets.length === 1) {
        const res = await dataAPI.deleteVolume(targets[0].volume);
        totalChunks = res.total_chunks_deleted ?? 0;
        totalSkipped = (res.skipped ?? []).length;
      } else {
        const res = await dataAPI.deleteVolumesBulk({
          volumes: targets.map((t) => t.volume),
        });
        totalChunks = res.total_chunks_deleted ?? 0;
        totalSkipped = (res.skipped ?? []).length;
      }
      const skippedSuffix = totalSkipped > 0 ? ` · 스킵 ${totalSkipped}` : "";
      toast.success(
        `${targets.length}개 파일 영구 삭제 완료 (총 ${totalChunks.toLocaleString()}개 청크${skippedSuffix})`,
      );
      invalidateVolumeQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ingestStatusQuery.queryKey });
      setDeleteDialog({ open: false, targets: [], busy: false });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "삭제 실패: 다시 시도해주세요");
      setDeleteDialog((prev) => ({ ...prev, busy: false }));
    }
  };

  const uncategorizedVolumes = useMemo(() => allVolumes.filter((v) => (v.sources ?? []).length === 0), [allVolumes]);

  // Qdrant에는 있지만 카테고리 테이블에 없는 source 감지 (ADR-26)
  const unregisteredSources = useMemo(() => {
    if (!categoryStats) return [];
    const registeredKeys = new Set(categories.map((c) => c.key));
    return categoryStats.filter((s) => !registeredKeys.has(s.source)).map((s) => s.source);
  }, [categoryStats, categories]);

  const openTransfer = (key: string | null, name: string, color?: string) => {
    setTransferTarget({ key, name, color });
    setTransferOpen(true);
  };

  // source key → stats 매핑 (O(1) 조회용)
  const statsMap = useMemo(() => {
    const map = new Map<string, CategoryDocumentStats>();
    categoryStats?.forEach((s) => {
      map.set(s.source, s);
    });
    return map;
  }, [categoryStats]);

  function toggleExpand(key: string) {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  const createMutation = useMutation({
    mutationFn: (data: FormState) =>
      dataSourceCategoryAPI.create({
        key: data.key,
        name: data.name,
        description: data.description,
        color: data.color,
        sort_order: categories.length + 1,
        is_active: data.is_active,
        is_searchable: true, // 미구현 기능, 기본값 유지
      }),
    onSuccess: () => {
      toast.success("카테고리가 생성되었습니다");
      queryClient.invalidateQueries({ queryKey: categoriesQueryOptions.queryKey });
      closeSheet();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<FormState> }) => dataSourceCategoryAPI.update(id, data),
    onSuccess: () => {
      toast.success("카테고리가 수정되었습니다");
      queryClient.invalidateQueries({ queryKey: categoriesQueryOptions.queryKey });
      closeSheet();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => dataSourceCategoryAPI.delete(id),
    onSuccess: () => {
      toast.success("카테고리가 비활성화되었습니다");
      queryClient.invalidateQueries({ queryKey: categoriesQueryOptions.queryKey });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // 다음 사용 가능한 알파벳 자동 계산 (A→Z 순)
  const nextKey = useMemo(() => {
    const usedKeys = new Set(categories.map((c) => c.key.toUpperCase()));
    for (let i = 65; i <= 90; i++) {
      const letter = String.fromCharCode(i);
      if (!usedKeys.has(letter)) return letter;
    }
    return "";
  }, [categories]);

  function openCreate() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, key: nextKey });
    setSheetOpen(true);
  }

  function openEdit(cat: DataSourceCategory) {
    setEditing(cat);
    setForm({
      key: cat.key,
      name: cat.name,
      description: cat.description,
      color: cat.color,
      is_active: cat.is_active,
    });
    setSheetOpen(true);
  }

  function closeSheet() {
    setSheetOpen(false);
    setEditing(null);
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (editing) {
      updateMutation.mutate({
        id: editing.id,
        data: {
          name: form.name,
          description: form.description,
          color: form.color,
          is_active: form.is_active,
        },
      });
    } else {
      createMutation.mutate(form);
    }
  }

  function handleDeactivate(cat: DataSourceCategory) {
    if (!confirm(`"${cat.name}" 카테고리를 비활성화하시겠습니까?`)) return;
    deleteMutation.mutate(cat.id);
  }

  const isPending = createMutation.isPending || updateMutation.isPending;
  const [showInactive, setShowInactive] = useState(false);
  const visibleCategories = showInactive ? categories : categories.filter((c) => c.is_active);
  const inactiveCount = categories.filter((c) => !c.is_active).length;

  if (categoriesQuery.isError && !categoriesQuery.data) {
    return (
      <QueryErrorNotice
        message="카테고리를 불러오지 못했습니다."
        isRetrying={categoriesQuery.isFetching}
        onRetry={() => void categoriesQuery.refetch()}
      />
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-48 text-muted-foreground">
        <p className="text-sm">카테고리 로딩 중...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {categoriesQuery.isError && (
        <QueryErrorNotice
          message="카테고리를 갱신하지 못했습니다."
          hasPreviousData
          isRetrying={categoriesQuery.isFetching}
          onRetry={() => void categoriesQuery.refetch()}
        />
      )}
      {statsQuery.isError && (
        <QueryErrorNotice
          message="카테고리별 문서 현황을 불러오지 못했습니다."
          hasPreviousData={categoryStats !== undefined}
          isRetrying={statsQuery.isFetching}
          onRetry={() => void statsQuery.refetch()}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          카테고리 목록{" "}
          <span className="ml-1 text-sm font-normal text-muted-foreground">{visibleCategories.length}개</span>
        </h2>
        <div className="flex items-center gap-2">
          {inactiveCount > 0 && (
            <button
              type="button"
              onClick={() => setShowInactive((v) => !v)}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              {showInactive ? "비활성 숨기기" : `비활성 ${inactiveCount}개 보기`}
            </button>
          )}
          <Button size="sm" onClick={openCreate}>
            <Plus className="w-3.5 h-3.5 mr-1.5" />새 카테고리
          </Button>
        </div>
      </div>

      {/* 미등록 source 경고 (ADR-26: Qdrant에 있지만 카테고리 미등록) */}
      {unregisteredSources.length > 0 && (
        <div className="rounded-lg border border-warning-border bg-warning-soft p-3 flex items-start gap-3">
          <Tag className="w-4 h-4 text-warning mt-0.5 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-warning">
              분류가 등록되지 않은 데이터 소스가 {unregisteredSources.length}개 있습니다
            </p>
            <p className="text-xs text-warning mt-0.5">검색 티어에서 사용하려면 카테고리로 등록하세요</p>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {unregisteredSources.map((source) => (
                <Button
                  key={source}
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs border-warning-border text-warning hover:bg-warning-soft"
                  onClick={() => {
                    setEditing(null);
                    setForm({ ...EMPTY_FORM, key: source, name: source });
                    setSheetOpen(true);
                  }}
                >
                  <Plus className="w-3 h-3 mr-1" />
                  {source} 등록
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 테이블 */}
      <Card className="@container p-0" role="region" aria-label="카테고리 목록">
        <table className="w-full text-sm @max-[40rem]:block">
          <thead className="@max-[40rem]:sr-only">
            <tr className="border-b bg-admin-muted/40">
              <th className="w-8 px-2 py-2.5" />
              {/* Key 컬럼은 사용자에게 의미가 없어 숨김 (시스템 내부 식별자).
                  새 카테고리 추가 시 backend 가 자동 생성. */}
              <th className="text-left font-medium px-4 py-2.5 min-w-32 whitespace-nowrap">이름</th>
              <th className="text-left font-medium px-4 py-2.5 whitespace-nowrap">문서 / 데이터 조각</th>
              <th className="text-left font-medium px-4 py-2.5 hidden sm:table-cell">색상</th>
              <th className="text-center font-medium px-4 py-2.5">상태</th>
              <th className="text-right font-medium px-4 py-2.5">액션</th>
            </tr>
          </thead>
          <tbody className="@max-[40rem]:block">
            {visibleCategories.map((cat) => {
              const colors = getCategoryColors(cat.color);
              const stat = statsMap.get(cat.key);
              const hasVolumes = stat && stat.volume_count > 0;
              const isExpanded = expandedKeys.has(cat.key);

              return (
                <Fragment key={cat.id}>
                  <tr
                    className={`border-b last:border-0 transition-colors hover:bg-primary/5 @max-[40rem]:grid @max-[40rem]:grid-cols-[auto_minmax(0,1fr)_auto] @max-[40rem]:items-center @max-[40rem]:gap-x-2 @max-[40rem]:p-3 @max-[40rem]:[&>td]:p-0 ${hasVolumes ? "cursor-pointer" : ""}`}
                    onClick={() => hasVolumes && toggleExpand(cat.key)}
                  >
                    {/* 확장 아이콘 */}
                    <td className="w-8 px-2 py-3 text-center @max-[40rem]:w-auto">
                      {hasVolumes && (
                        <button
                          type="button"
                          aria-label={`${cat.name} 문서 ${isExpanded ? "접기" : "펼치기"}`}
                          aria-expanded={isExpanded}
                          className="inline-flex size-7 items-center justify-center rounded hover:bg-primary/10 @max-[40rem]:size-11"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpand(cat.key);
                          }}
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-muted-foreground" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-muted-foreground" />
                          )}
                        </button>
                      )}
                    </td>
                    {/* Key cell 숨김 (header 와 일치) */}
                    <td className="min-w-0 px-4 py-3 font-semibold [overflow-wrap:anywhere] @max-[40rem]:col-start-2">
                      {cat.name}
                    </td>
                    {/* 문서 / 청크 */}
                    <td className="px-4 py-3 whitespace-nowrap @max-[40rem]:col-span-3 @max-[40rem]:row-start-2">
                      {statsLoading ? (
                        <Skeleton className="h-4 w-28" />
                      ) : stat && stat.volume_count > 0 ? (
                        <span className="text-sm">
                          <span className="font-semibold">{stat.volume_count}</span>
                          <span className="text-muted-foreground"> 문서 · </span>
                          <span className="font-semibold">{stat.total_chunks.toLocaleString()}</span>
                          <span className="text-muted-foreground"> 조각</span>
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">
                          {statsQuery.isError ? "현황 확인 필요" : "문서 없음"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 @max-[40rem]:hidden">
                      <div className={`w-5 h-5 rounded-full ${colors.bg} border ${colors.border}`} title={cat.color} />
                    </td>
                    <td className="px-4 py-3 text-center @max-[40rem]:col-start-3 @max-[40rem]:row-start-1">
                      <Badge
                        className={
                          cat.is_active
                            ? "bg-success-soft text-success hover:bg-success-soft border border-success-border"
                            : "bg-secondary text-muted-foreground hover:bg-secondary border border-border"
                        }
                      >
                        {cat.is_active ? "활성" : "비활성"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right @max-[40rem]:col-span-3 @max-[40rem]:row-start-3">
                      <div className="flex flex-wrap items-center justify-end gap-1 @max-[40rem]:mt-2 @max-[40rem]:justify-start @max-[40rem]:gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2"
                          title="편집"
                          aria-label={`${cat.name} 편집`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEdit(cat);
                          }}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span className="hidden @max-[40rem]:inline">편집</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2"
                          onClick={(e) => {
                            e.stopPropagation();
                            openTransfer(cat.key, cat.name, cat.color);
                          }}
                          title="문서 관리"
                          aria-label={`${cat.name} 문서 관리`}
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span className="hidden @max-[40rem]:inline">문서 관리</span>
                        </Button>
                        {cat.is_active && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-destructive hover:text-destructive"
                            title="비활성화"
                            aria-label={`${cat.name} 비활성화`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeactivate(cat);
                            }}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>

                  {/* 확장 행: volume 목록 */}
                  {isExpanded && stat && (
                    <tr className="bg-admin-muted/20 @max-[40rem]:block">
                      <td className="@max-[40rem]:hidden" />
                      <td colSpan={5} className="px-4 pb-3 pt-1 @max-[40rem]:block">
                        <div className={`border-l-[3px] pl-3 ml-2 ${colors.border}`}>
                          <p className="text-xs text-muted-foreground mb-2">포함된 문서</p>
                          <div className="space-y-2">
                            {stat.volumes.map((vol) => (
                              <div key={vol} className="flex items-center gap-2 flex-wrap">
                                <span className="min-w-0 text-sm [overflow-wrap:anywhere]">{vol}</span>
                                <Badge variant="outline" className="text-xs gap-1">
                                  <Tag className="w-3 h-3" />
                                  {cat.key}
                                </Badge>
                                <button
                                  type="button"
                                  className="inline-flex size-7 items-center justify-center rounded text-muted-foreground hover:text-foreground transition-colors @max-[40rem]:size-11"
                                  aria-label={`${cat.key} 카테고리에서 ${vol} 제거`}
                                  title={`${cat.key} 카테고리에서 제거 (데이터는 보존)`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (confirm(`"${vol}"을(를) ${cat.name} 카테고리에서 제거하시겠습니까?`)) {
                                      removeTagMutation.mutate(
                                        { volume: vol, source: cat.key },
                                        { onError: (err: Error) => toast.error(err.message) },
                                      );
                                    }
                                  }}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  className="inline-flex size-7 items-center justify-center rounded text-muted-foreground hover:text-destructive transition-colors @max-[40rem]:size-11"
                                  aria-label={`${vol} 영구 삭제`}
                                  title="파일 영구 삭제 (Qdrant + DB 모두)"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openDeleteSingle(vol);
                                  }}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {uncategorizedVolumes.length > 0 && (
              <tr className="border-t-2 border-dashed border-warning-border bg-warning-soft/50 @max-[40rem]:flex @max-[40rem]:flex-wrap @max-[40rem]:items-center @max-[40rem]:gap-2 @max-[40rem]:p-3 @max-[40rem]:[&>td]:p-0">
                <td className="px-4 py-3 w-8 @max-[40rem]:hidden"></td>
                {/* Key cell 숨김 (header 와 일치) */}
                <td className="px-4 py-3 font-semibold text-warning @max-[40rem]:basis-full">미분류 문서</td>
                <td className="px-4 py-3 text-warning">
                  {uncategorizedVolumes.length}권 /{" "}
                  {uncategorizedVolumes.reduce((sum, v) => sum + v.chunk_count, 0).toLocaleString()}
                </td>
                <td className="px-4 py-3 @max-[40rem]:hidden">
                  <div className="w-5 h-5 rounded-full bg-muted-foreground/40 border border-muted-foreground/50" />
                </td>
                <td className="px-4 py-3">
                  <Badge className="bg-warning-soft text-warning hover:bg-warning-soft border border-warning-border text-xs">
                    미분류
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs text-warning border-warning-border"
                    onClick={() => openTransfer(null, "미분류 문서")}
                  >
                    분류하기
                  </Button>
                </td>
              </tr>
            )}
            {visibleCategories.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-muted-foreground">
                  카테고리가 없습니다. 새 카테고리를 추가하세요.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      {/* 추가/수정 Sheet */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="flex flex-col p-0 gap-0">
          {/* 헤더 — Key Badge 제거 (시스템 내부 식별자, 사용자에게 노출 안 함) */}
          <SheetHeader className="px-6 pt-6 pb-4 border-b">
            <SheetTitle className="text-base">{editing ? "카테고리 수정" : "새 카테고리 추가"}</SheetTitle>
          </SheetHeader>

          {/* 폼 본문 */}
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-y-auto">
            <div className="flex-1 px-6 py-6 space-y-6">
              {/* 이름 */}
              <div className="space-y-2">
                <Label htmlFor="cat-name">
                  이름 <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="cat-name"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="예: 말씀선집"
                  required
                />
              </div>

              {/* 설명 */}
              <div className="space-y-2">
                <Label htmlFor="cat-desc">설명</Label>
                <Input
                  id="cat-desc"
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="예: 615권 텍스트 데이터"
                />
              </div>

              {/* 색상 */}
              <div className="space-y-3">
                <Label>색상</Label>
                <div className="flex flex-wrap items-center gap-2">
                  {COLOR_OPTIONS.map((opt) => {
                    const c = getCategoryColors(opt.key);
                    const selected = form.color === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, color: opt.key }))}
                        className={`w-8 h-8 rounded-full border-2 transition-all ${c.bg} ${
                          selected
                            ? `${c.border} ring-2 ring-offset-2 ${c.activeRing}`
                            : "border-transparent hover:scale-110"
                        }`}
                        title={opt.label}
                        aria-label={opt.label}
                        aria-pressed={selected}
                      />
                    );
                  })}
                </div>
              </div>

              {/* 활성 상태 (수정 시에만) */}
              {editing && (
                <div className="flex items-center gap-3 py-1">
                  <Checkbox
                    id="cat-active"
                    checked={form.is_active}
                    onCheckedChange={(v) => setForm((f) => ({ ...f, is_active: !!v }))}
                  />
                  <Label htmlFor="cat-active" className="text-sm font-normal cursor-pointer">
                    활성 상태
                  </Label>
                </div>
              )}
            </div>

            {/* 하단 버튼 — 고정 */}
            <div className="px-6 py-4 border-t bg-background flex gap-2">
              <Button type="submit" disabled={isPending} className="flex-1">
                {isPending ? "저장 중..." : editing ? "수정" : "생성"}
              </Button>
              <Button type="button" variant="outline" onClick={closeSheet} className="flex-1">
                취소
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>

      {transferTarget && (
        <VolumeTransferSheet
          open={transferOpen}
          onOpenChange={setTransferOpen}
          categoryKey={transferTarget.key}
          categoryName={transferTarget.name}
          categoryColor={transferTarget.color}
        />
      )}

      {/* ADR-30 Phase 3 — 영구 삭제 확인 다이얼로그 */}
      <DeleteConfirmDialog
        open={deleteDialog.open}
        onOpenChange={(open) => setDeleteDialog((prev) => (open ? prev : { open: false, targets: [], busy: false }))}
        targets={deleteDialog.targets}
        busy={deleteDialog.busy}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteDialog({ open: false, targets: [], busy: false })}
      />
    </div>
  );
}
