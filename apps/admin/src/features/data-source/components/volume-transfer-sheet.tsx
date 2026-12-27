"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { UnsavedFooter, useUnsavedClose } from "@/components/unsaved-footer";
import { dataSourceCategoryAPI } from "@/features/data-source/api";
import { getCategoryColors } from "@/features/data-source/category-colors";
import VolumeTransfer from "@/features/data-source/components/volume-transfer";
import { invalidateVolumeQueries, useActiveCategories, useAllVolumes } from "@/features/data-source/hooks";

interface VolumeTransferSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categoryKey: string | null;
  categoryName: string;
  categoryColor?: string;
}

export default function VolumeTransferSheet({
  open,
  onOpenChange,
  categoryKey,
  categoryName,
  categoryColor,
}: VolumeTransferSheetProps) {
  const queryClient = useQueryClient();
  const { data: allVolumes = [], refetch } = useAllVolumes();
  const { data: activeCategories = [] } = useActiveCategories();

  const [includedVolumes, setIncludedVolumes] = useState<Set<string>>(new Set());
  const [initialIncluded, setInitialIncluded] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const categoryMap = useMemo(
    () => new Map(activeCategories.map((c) => [c.key, { name: c.name, color: c.color }])),
    [activeCategories],
  );

  const [selectedCategoryForUncategorized, setSelectedCategoryForUncategorized] = useState<string>("");

  const effectiveKey = categoryKey ?? selectedCategoryForUncategorized;

  useEffect(() => {
    if (open) {
      refetch();
    }
  }, [open, refetch]);

  useEffect(() => {
    if (open && allVolumes.length > 0) {
      // 분류를 고르지 않은 미분류 화면은 빈 목록이다. 앞에서 본 분류의 목록과 옮긴 것이 남지 않게 한다.
      const included = new Set(
        effectiveKey ? allVolumes.filter((v) => (v.sources ?? []).includes(effectiveKey)).map((v) => v.volume) : [],
      );
      // biome-ignore lint/nursery/useReactCompiler: 전환 중 시트 열기에 따른 기존 선택 집합 초기화를 보존한다.
      setIncludedVolumes(included);
      setInitialIncluded(included);
    }
  }, [open, allVolumes, effectiveKey]);

  const handleMove = useCallback((volumes: string[], direction: "add" | "remove") => {
    setIncludedVolumes((prev) => {
      const next = new Set(prev);
      if (direction === "add") {
        volumes.forEach((v) => {
          next.add(v);
        });
      } else {
        volumes.forEach((v) => {
          next.delete(v);
        });
      }
      return next;
    });
  }, []);

  const diff = useMemo(() => {
    const added = Array.from(includedVolumes).filter((v) => !initialIncluded.has(v));
    const removed = Array.from(initialIncluded).filter((v) => !includedVolumes.has(v));
    return { added, removed };
  }, [includedVolumes, initialIncluded]);

  const hasChanges = diff.added.length > 0 || diff.removed.length > 0;

  const handleSave = async () => {
    if (!effectiveKey || !hasChanges) return;

    setSaving(true);
    const errors: string[] = [];
    const skippedMessages: string[] = [];
    let totalChunks = 0;

    try {
      if (diff.added.length > 0) {
        const res = await dataSourceCategoryAPI.addVolumeTagsBulk({
          volumes: diff.added,
          source: effectiveKey,
        });
        totalChunks += res.total_chunks_modified ?? 0;
        (res.skipped_volumes ?? []).forEach((s) => {
          skippedMessages.push(`${s.volume}: ${s.reason}`);
        });
      }
      if (diff.removed.length > 0) {
        const res = await dataSourceCategoryAPI.removeVolumeTagsBulk({
          volumes: diff.removed,
          source: effectiveKey,
        });
        totalChunks += res.total_chunks_modified ?? 0;
        (res.skipped_volumes ?? []).forEach((s) => {
          skippedMessages.push(`${s.volume}: ${s.reason}`);
        });
      }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "요청 실패");
    }

    setSaving(false);

    if (errors.length > 0) {
      toast.error("저장 실패", { description: errors.join(", ") });
      return;
    }

    if (skippedMessages.length > 0) {
      toast.warning(`일부 볼륨 스킵 (${skippedMessages.length}건)`, {
        description: skippedMessages.slice(0, 3).join(", "),
      });
    } else {
      toast.success(
        `저장 완료 (추가 ${diff.added.length}건, 제거 ${diff.removed.length}건, ${totalChunks.toLocaleString()}청크)`,
      );
    }
    invalidateVolumeQueries(queryClient);
    onOpenChange(false);
  };

  const handleCancel = () => {
    setIncludedVolumes(initialIncluded);
    setSelectedCategoryForUncategorized("");
    onOpenChange(false);
  };
  const { asking, requestClose, keep } = useUnsavedClose({ dirty: hasChanges, busy: saving, onClose: handleCancel });

  const colors = categoryColor ? getCategoryColors(categoryColor) : null;

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && requestClose()}>
      <DialogContent className="inset-4 mx-auto my-auto h-auto max-h-[calc(100vh-4rem)] max-w-5xl sm:inset-8 sm:max-h-[calc(100vh-6rem)]">
        {/* 헤더 */}
        <div className="flex items-center justify-between border-b px-6 py-4 shrink-0">
          <Dialog.Title className="flex items-center gap-2.5 text-base font-semibold">
            {categoryKey ? (
              <>
                <Badge variant="outline" className={`font-mono text-xs ${colors?.text ?? ""} ${colors?.bg ?? ""}`}>
                  {categoryKey}
                </Badge>
                {categoryName}
              </>
            ) : (
              <span className="text-warning">미분류 문서 분류</span>
            )}
            <span className="text-muted-foreground font-normal text-sm">· 문서 관리</span>
          </Dialog.Title>
          <Dialog.Close
            aria-label="닫기"
            className="rounded-lg p-2 text-muted-foreground hover:bg-admin-muted hover:text-foreground transition-colors"
          >
            <X className="h-5 w-5" />
          </Dialog.Close>
        </div>

        {/* 미분류 모드: 카테고리 선택 */}
        {!categoryKey && (
          <div className="px-6 pt-4 shrink-0">
            <p className="text-sm font-medium text-muted-foreground mb-1.5 block">분류할 카테고리 선택</p>
            <NativeSelect
              aria-label="분류할 카테고리"
              value={selectedCategoryForUncategorized}
              onChange={(e) => setSelectedCategoryForUncategorized(e.target.value)}
              className="bg-background"
            >
              <option value="">카테고리를 선택하세요</option>
              {activeCategories.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name} ({c.key})
                </option>
              ))}
            </NativeSelect>
          </div>
        )}

        {/* Transfer 컴포넌트 */}
        <div className="flex-1 min-h-0 px-6 py-4">
          <VolumeTransfer
            allVolumes={allVolumes}
            includedVolumes={includedVolumes}
            onMove={handleMove}
            categoryMap={categoryMap}
          />
        </div>

        {/* 하단 */}
        <div className="border-t px-6 py-4 shrink-0">
          {/* 변경 요약 */}
          {hasChanges && (
            <div className="mb-3 px-4 py-2.5 bg-warning-soft border border-warning-border rounded-lg text-sm text-warning">
              변경 예정:
              {diff.added.length > 0 && <span className="font-medium"> +{diff.added.length}건 추가</span>}
              {diff.removed.length > 0 && <span className="font-medium"> -{diff.removed.length}건 제거</span>}
              {!effectiveKey && <span> · 분류할 카테고리를 골라 주세요.</span>}
            </div>
          )}

          {/* 저장 프로그레스 */}
          {saving && (
            <div className="mb-3 text-sm text-muted-foreground text-center">
              처리 중... (한 번의 요청으로 일괄 적용)
            </div>
          )}

          {/* 버튼 */}
          {asking ? (
            <UnsavedFooter
              onKeep={keep}
              onDiscard={handleCancel}
              onSave={() => void handleSave()}
              canSave={!!effectiveKey}
            />
          ) : (
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={requestClose} disabled={saving}>
                취소
              </Button>
              <Button onClick={handleSave} disabled={!hasChanges || saving || !effectiveKey}>
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                    저장 중...
                  </>
                ) : hasChanges ? (
                  `저장 (${diff.added.length + diff.removed.length}건 변경)`
                ) : (
                  "변경 없음"
                )}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog.Root>
  );
}
