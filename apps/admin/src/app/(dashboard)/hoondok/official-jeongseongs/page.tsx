"use client";

import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, Suspense, useMemo, useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { useLeaveGuard } from "@/components/leave-guard";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsViewer } from "@/features/auth/hooks";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { OfficialForm, type PanelLeaving } from "@/features/hoondok/official-jeongseongs/official-form";
import {
  OFFICIALS_KEY,
  officialJeongseongsAPI,
  officialPeriodLabel,
  officialStateBadge,
  sortOfficials,
} from "@/features/hoondok/official-jeongseongs-api";
import { useIsMobile } from "@/hooks/use-mobile";

const LIST_PATH = "/hoondok/official-jeongseongs";
/** 이 폭부터 목록 옆에 편집 패널을 함께 둔다. 좁으면 행을 눌러 /[id] 페이지로 간다. */
const PANEL_MIN_WIDTH = 1024;
const HEAD = "text-xs font-medium text-muted-foreground";

/** API-HD-129 공식 정성 목록. 사용자 홈 훈독 판 아래 한 줄로 알리고, 함께하기를 누른 사람만 참여한다. */
export default function OfficialJeongseongsPage() {
  return (
    <Suspense fallback={null}>
      <OfficialJeongseongs />
    </Suspense>
  );
}

function OfficialJeongseongs() {
  const router = useRouter();
  const { leave } = useLeaveGuard();
  const viewer = useIsViewer();
  const wide = !useIsMobile(PANEL_MIN_WIDTH);
  // ?id 가 없으면 첫 행, ?id= (빈 값)이면 패널을 닫은 상태. 새로 고침·뒤로 가기에도 남는다.
  const idParam = useSearchParams().get("id");
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: OFFICIALS_KEY,
    queryFn: () => officialJeongseongsAPI.list(),
  });
  const items = useMemo(() => sortOfficials(data?.items ?? []), [data]);
  const selected = wide ? (idParam === null ? items[0] : items.find((row) => row.id === idParam)) : undefined;

  // 옆 패널의 고친 상태와, 묻는 동안 하려던 일. 처음 값으로 되돌리거나 저장이 시작되면 묻던 것도 걷는다.
  const [draft, setDraft] = useState({ dirty: false, busy: false });
  const [leaving, setLeaving] = useState<PanelLeaving | null>(null);
  if (leaving && (!draft.dirty || draft.busy)) setLeaving(null);

  /** 패널을 다른 줄로 바꾼다. 빈 id 는 패널 닫기 */
  function select(id: string) {
    if (draft.busy) return;
    const go = () => leave(() => router.replace(`${LIST_PATH}?id=${encodeURIComponent(id)}`, { scroll: false }));
    if (draft.dirty) setLeaving({ go });
    else go();
  }
  function open(id: string) {
    if (!wide) router.push(`${LIST_PATH}/${id}`);
    else if (id !== selected?.id) select(id);
  }

  return (
    <div className="space-y-5 page-wide">
      <AdminPageHeader
        title="공식 정성"
        description="협회가 정한 정성을 등록해요. 사용자 홈 판 아래 한 줄로 알리고, 함께하기를 누른 사람만 참여해요. 말씀은 그날의 공통 훈독을 그대로 써요."
        actions={
          !viewer && (
            <Link href={`${LIST_PATH}/new`} className={buttonVariants()}>
              <Plus className="w-4 h-4 mr-1" aria-hidden />새 공식 정성
            </Link>
          )
        }
      />

      <div className={selected ? "grid grid-cols-[minmax(0,1fr)_360px] items-start gap-5" : undefined}>
        <section aria-labelledby="official-list-heading" className="min-w-0 overflow-hidden rounded-lg border bg-card">
          <div className="border-b px-4 py-3">
            <h2 id="official-list-heading" className="text-base font-semibold">
              정성 목록{" "}
              {data && !isError && (
                <span className="ml-1.5 text-sm font-normal text-muted-foreground">{items.length}건</span>
              )}
            </h2>
          </div>

          {isLoading ? (
            <div>
              {["s1", "s2", "s3"].map((key, i) => (
                <div key={key} className={`px-5 py-4 ${i !== 0 ? "border-t" : ""}`}>
                  <Skeleton className="h-5 w-full" />
                </div>
              ))}
            </div>
          ) : isError ? (
            <div role="alert" className="space-y-3 p-8 text-center">
              <p className="text-muted-foreground text-sm">
                {loadErrorMessage(error, "공식 정성 목록을 불러올 수 없습니다.")}
              </p>
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                다시 시도
              </Button>
            </div>
          ) : items.length === 0 ? (
            <p className="p-8 text-center text-muted-foreground text-sm">
              {viewer
                ? "아직 공식 정성이 없습니다."
                : "아직 공식 정성이 없습니다. '새 공식 정성'으로 첫 정성을 등록해 보세요."}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-admin-muted/40 hover:bg-admin-muted/40">
                  <TableHead className={HEAD}>이름</TableHead>
                  <TableHead className={HEAD}>상태</TableHead>
                  <TableHead className={HEAD}>기간</TableHead>
                  <TableHead className={HEAD}>참여</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => {
                  const badge = officialStateBadge(item);
                  const isSelected = item.id === selected?.id;
                  return (
                    <TableRow
                      key={item.id}
                      data-id={item.id}
                      data-state={isSelected ? "selected" : undefined}
                      aria-current={isSelected ? "true" : undefined}
                      className="cursor-pointer hover:bg-admin-muted/30 transition-colors"
                      onClick={() => open(item.id)}
                    >
                      <TableCell
                        className={`${selected ? "min-w-[8rem]" : "min-w-[14rem]"} max-w-[28rem] whitespace-normal`}
                      >
                        <Link
                          href={`${LIST_PATH}/${item.id}`}
                          data-leave-guard={wide ? "off" : undefined}
                          className="text-sm font-medium hover:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (wide) {
                              e.preventDefault();
                              open(item.id);
                            }
                          }}
                        >
                          {item.name}
                        </Link>
                        <small className="block text-xs text-muted-foreground">{item.intro}</small>
                      </TableCell>
                      <TableCell>
                        <StatusBadge tone={badge.tone} className={badge.className}>
                          {badge.label}
                        </StatusBadge>
                      </TableCell>
                      {/* 패널이 열려 목록이 좁으면 기간을 "12월 6일 ~ / 1월 14일 · / 40일" 단위로만 접어 가로 스크롤을 피한다 */}
                      <TableCell className={`text-sm text-muted-foreground ${selected ? "whitespace-normal" : ""}`}>
                        {officialPeriodLabel(item)
                          .split(/(?<=[~·]) /)
                          .map((part, i) => (
                            <Fragment key={part}>
                              {i > 0 && " "}
                              <span className="inline-block whitespace-nowrap">{part}</span>
                            </Fragment>
                          ))}
                      </TableCell>
                      <TableCell className="text-sm tabular-nums whitespace-nowrap">
                        {item.state === "upcoming" ? "—" : `${item.participants.toLocaleString("ko-KR")}명`}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          <p className="border-t px-4 py-3 text-xs text-muted-foreground">
            참여는 익명 숫자만 보여요. 참여한 사람의 이름·계정은 관리자 화면에도 없어요.
          </p>
        </section>

        {selected && (
          <OfficialForm
            key={`${selected.id}:${selected.updated_at}`}
            item={selected}
            panel={{ onClose: () => select(""), onDirtyChange: setDraft, leaving, onLeavingChange: setLeaving }}
          />
        )}
      </div>
    </div>
  );
}
