"use client";

import { ChevronDown, ChevronUp, GripVertical, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import type { SearchTier } from "@/features/chatbot/types";
import { useSearchableCategories } from "@/features/data-source/hooks";

interface SearchTierEditorProps {
  tiers: SearchTier[];
  onChange: (tiers: SearchTier[]) => void;
}

export default function SearchTierEditor({ tiers, onChange }: SearchTierEditorProps) {
  const { data: categories = [] } = useSearchableCategories();

  function addTier() {
    const defaultSource = categories[0]?.key ?? "A";
    onChange([...tiers, { sources: [defaultSource], min_results: 3, score_threshold: 0.1 }]);
  }

  function removeTier(index: number) {
    onChange(tiers.filter((_, i) => i !== index));
  }

  function updateTier(index: number, updates: Partial<SearchTier>) {
    onChange(tiers.map((t, i) => (i === index ? { ...t, ...updates } : t)));
  }

  function moveTier(index: number, direction: -1 | 1) {
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= tiers.length) return;
    const next = [...tiers];
    [next[index], next[newIndex]] = [next[newIndex], next[index]];
    onChange(next);
  }

  function toggleSource(index: number, source: string) {
    const tier = tiers[index];
    const sources = tier.sources.includes(source)
      ? tier.sources.filter((s) => s !== source)
      : [...tier.sources, source];
    if (sources.length > 0) {
      updateTier(index, { sources });
    }
  }

  function handleScoreInput(index: number, raw: string) {
    const val = parseFloat(raw);
    if (Number.isNaN(val)) return;
    updateTier(index, {
      score_threshold: Math.round(Math.max(0, Math.min(1, val)) * 100) / 100,
    });
  }

  if (tiers.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-6 text-center space-y-3">
        <p className="text-sm text-muted-foreground">검색 티어가 없습니다. 티어를 추가해주세요.</p>
        <Button variant="outline" size="sm" onClick={addTier}>
          <Plus className="w-3.5 h-3.5 mr-1.5" />
          티어 추가
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {tiers.map((tier, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 편집 목록이지만 입력이 모두 제어라 값은 섞이지 않는다. 삭제·이동 때 포커스를 지키는 안정 id 는 상태 모양을 바꾸는 별도 작업
        <div key={index} className="rounded-xl border bg-admin-muted/20 overflow-hidden">
          {/* 티어 헤더 */}
          <div className="flex items-center justify-between px-4 py-2.5 bg-admin-muted/40 border-b">
            <div className="flex items-center gap-2">
              <GripVertical className="w-4 h-4 text-muted-foreground/50" />
              <span className="text-sm font-medium">Tier {index + 1}</span>
              {index === 0 && (
                <span className="text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">최우선</span>
              )}
            </div>
            <div className="flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={() => moveTier(index, -1)}
                disabled={index === 0}
                title="위로 이동"
                aria-label={`티어 ${index + 1} 위로 이동`}
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={() => moveTier(index, 1)}
                disabled={index === tiers.length - 1}
                title="아래로 이동"
                aria-label={`티어 ${index + 1} 아래로 이동`}
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                onClick={() => removeTier(index)}
                title="삭제"
                aria-label={`티어 ${index + 1} 삭제`}
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>

          <div className="px-4 py-4 space-y-4">
            {/* 데이터 소스 토글 */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">데이터 소스</Label>
              <div className="flex gap-1.5">
                {categories.map((cat) => {
                  const isSelected = tier.sources.includes(cat.key);
                  return (
                    <button
                      key={cat.key}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => toggleSource(index, cat.key)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors ${
                        isSelected
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background text-muted-foreground border-border hover:bg-accent hover:text-accent-foreground"
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                선택된 소스:{" "}
                <span className="font-medium">
                  {tier.sources.map((s) => categories.find((c) => c.key === s)?.name ?? s).join(", ")}
                </span>
              </p>
            </div>

            {/* 최소 결과 수 */}
            <div className="space-y-1.5">
              <Label htmlFor={`min-results-${index}`} className="text-xs text-muted-foreground">
                최소 결과 수
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  (이 티어에서 최소 몇 개가 나와야 통과)
                </span>
              </Label>
              <Input
                id={`min-results-${index}`}
                type="number"
                min={1}
                max={20}
                value={tier.min_results}
                onChange={(e) =>
                  updateTier(index, {
                    min_results: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                  })
                }
                className="w-24 h-8 text-sm"
              />
            </div>

            {/* 점수 임계값 — 슬라이더 + 입력값 연동 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor={`score-threshold-${index}`} className="text-xs text-muted-foreground">
                  점수 임계값
                  <span className="ml-1 text-xs font-normal text-muted-foreground">
                    (RRF fusion 점수 기준, 0.05~0.3 권장)
                  </span>
                </Label>
              </div>
              <div className="flex items-center gap-3">
                <Slider
                  aria-label={`티어 ${index + 1} 점수 임계값`}
                  value={[tier.score_threshold ?? 0.1]}
                  onValueChange={(val) => {
                    const v = Array.isArray(val) ? val[0] : val;
                    updateTier(index, {
                      score_threshold: Math.round(v * 100) / 100,
                    });
                  }}
                  min={0}
                  max={1}
                  step={0.05}
                  className="flex-1"
                />
                <Input
                  id={`score-threshold-${index}`}
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={tier.score_threshold}
                  onChange={(e) => handleScoreInput(index, e.target.value)}
                  className="w-20 h-8 text-sm text-center"
                />
              </div>
            </div>
          </div>
        </div>
      ))}

      <Button variant="outline" size="sm" onClick={addTier}>
        <Plus className="w-3.5 h-3.5 mr-1.5" />
        티어 추가
      </Button>
    </div>
  );
}
