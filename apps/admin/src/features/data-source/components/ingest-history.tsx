// 중단된 파일의 재개 버튼과 처리 이력. 보여줄 항목이 없으면 아무것도 그리지 않는다.
"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Clock, RotateCcw, Upload } from "lucide-react";
import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ingestionJobsQuery } from "@/features/data-source/hooks";
import type { IngestionJobInfo, IngestionStatus } from "@/features/data-source/types";
import { stripFileExt } from "@/lib/utils";
import { DisplayNameEditor } from "./display-name-editor";
import type { ResumeTarget } from "./resume-upload-dialog";

export function IngestHistory({
  status,
  onResume,
}: {
  status: IngestionStatus | undefined;
  onResume: (target: ResumeTarget) => void;
}) {
  // 파일별 IngestionJob 목록 — display_name 인라인 편집용. completed row 와
  // filename 으로 lookup.
  const { data: jobs } = useQuery(ingestionJobsQuery);
  const jobsByFilename = useMemo(() => {
    const map = new Map<string, IngestionJobInfo>();
    jobs?.forEach((j) => {
      map.set(j.filename, j);
    });
    return map;
  }, [jobs]);

  const completedEntries = useMemo(() => Object.entries(status?.completed ?? {}).reverse(), [status?.completed]);
  const failedEntries = useMemo(() => Object.entries(status?.failed ?? {}), [status?.failed]);
  const inProgressEntries = useMemo(() => Object.entries(status?.in_progress ?? {}), [status?.in_progress]);

  return (
    <>
      {/* 중단된 파일 — 재개 업로드 */}
      {inProgressEntries.length > 0 && (
        <div className="rounded-xl border border-warning-border bg-warning-soft/40 overflow-hidden">
          <div className="px-4 py-3 border-b border-warning-border bg-warning-soft/60 flex items-center gap-2">
            <RotateCcw className="w-3.5 h-3.5 text-warning" />
            <span className="text-xs font-medium text-warning">중단된 파일 · 재개 가능</span>
            <span className="text-xs text-warning">같은 파일을 다시 업로드하면 중단 지점부터 이어서 처리합니다</span>
          </div>
          <div className="divide-y divide-warning-border/50">
            {inProgressEntries.map(([filename, entry]) => {
              const pct = Math.round((entry.next_chunk / entry.total) * 100);
              return (
                <div key={`inprogress-${filename}`} className="flex items-center gap-3 px-4 py-3">
                  <Clock className="w-4 h-4 text-warning shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm truncate" title={filename}>
                      {filename}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      <div className="flex-1 h-1.5 bg-warning-soft rounded-full overflow-hidden border border-warning-border">
                        <div className="h-full bg-warning rounded-full transition-all" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-xs text-warning shrink-0">
                        {entry.next_chunk.toLocaleString()} / {entry.total.toLocaleString()} ({pct}%)
                      </span>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs border-warning-border text-warning hover:bg-warning-soft shrink-0"
                    onClick={() => onResume({ filename, done: entry.next_chunk, total: entry.total })}
                  >
                    <Upload className="w-3 h-3 mr-1" />
                    재개 업로드
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 처리 이력 */}
      {(completedEntries.length > 0 || failedEntries.length > 0) && (
        <Card className="p-0 overflow-hidden">
          <div className="px-4 py-3 border-b bg-admin-muted/30">
            <span className="text-xs font-medium">처리 이력</span>
            <span className="text-xs text-muted-foreground ml-2">자동 갱신</span>
          </div>
          <div className="divide-y max-h-72 overflow-y-auto">
            {/* 실패 항목 (상단 표시) */}
            {failedEntries.map(([filename, error]) => (
              <div key={`fail-${filename}`} className="flex items-center gap-3 px-4 py-3 bg-danger-soft/60">
                <AlertCircle className="w-4 h-4 text-destructive shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm truncate" title={filename}>
                    {filename}
                  </p>
                  <p className="text-xs text-destructive mt-0.5 truncate" title={String(error)}>
                    {String(error)}
                  </p>
                </div>
                <Badge className="bg-danger-soft text-destructive hover:bg-danger-soft border border-danger-border text-xs shrink-0">
                  실패
                </Badge>
              </div>
            ))}

            {/* 완료 항목 — chat 응답에서 보일 사용자 친화적 표시명을 인라인 편집 */}
            {completedEntries.slice(0, 20).map(([filename, chunks]) => {
              const job = jobsByFilename.get(filename);
              return (
                <div key={`done-${filename}`} className="flex items-center gap-3 px-4 py-3">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <span className="text-sm truncate" title={filename}>
                      {filename}
                    </span>
                    {job ? (
                      <DisplayNameEditor
                        volumeKey={job.volume_key}
                        initialValue={job.display_name ?? null}
                        // 미설정 시 채팅에 자동 노출되는 default 표시명을
                        // placeholder 로 미리 보여준다 (확장자 제거된 형태).
                        placeholder={stripFileExt(filename)}
                      />
                    ) : null}
                  </div>
                  <Badge className="bg-success-soft text-success hover:bg-success-soft border border-success-border text-xs shrink-0">
                    {chunks}청크
                  </Badge>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </>
  );
}
