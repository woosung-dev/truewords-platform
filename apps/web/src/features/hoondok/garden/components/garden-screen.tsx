"use client";

import { Bookmark } from "lucide-react";
import Link from "next/link";
import { HoondokButton, HoondokMascot } from "@/components/hoondok";
import { ThemeGardenSections } from "@/features/hoondok/jeongseong/components/theme-screens";
import { PersonalUnsetNote } from "@/features/hoondok/personal/components/garden-entry";
import { DeviceRecordsEntry } from "@/features/hoondok/records/components/device-records";
import { WeekPastSection } from "@/features/hoondok/weekly/components/week-past";
import { useWeeklyHistory } from "@/features/hoondok/weekly/use-weekly";
import { AccountLoadError } from "@/features/identity/account-load-error";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";

import { CollectionsSection } from "./collections-section";

/**
 * 불러오는 동안의 자리 지킴. 글자 한 줄이면 데이터가 올 때 지난 주들·정성이 한꺼번에 들어와 화면이 크게 튄다.
 */
function GardenSkeleton() {
  return (
    <div className="gd-loading" role="status" aria-busy="true" aria-label="기록을 불러오는 중">
      <span className="skeleton gd-skeleton--cal" />
      <span className="skeleton gd-skeleton--row" />
    </div>
  );
}

export function GardenScreen() {
  const { user, isLoading: isUserLoading, isError, refetch } = useCurrentUser();
  const history = useWeeklyHistory(user?.id ?? null);
  if (isUserLoading)
    return (
      <section className="col gd-screen">
        <GardenSkeleton />
      </section>
    );

  if (!user && isError)
    return (
      <section className="col gd-screen">
        <AccountLoadError onRetry={() => void refetch()} />
        <DeviceRecordsEntry />
      </section>
    );

  if (!user)
    return (
      <section className="col gd-screen">
        <div className="gd-first">
          <HoondokMascot pose="welcome" size={80} fallback={<Bookmark size={28} aria-hidden="true" />} />
          <h2>로그인하면 훈독 기록과 정성을 볼 수 있어요</h2>
          <p>기기를 바꿔도 말씀 카드와 밑줄, 직접 쓴 한 줄을 이어서 볼 수 있어요.</p>
          <Link className="btn btn-primary" href={onboardingHref("/garden")}>
            로그인하고 기록 보기
          </Link>
        </div>
        <DeviceRecordsEntry />
        <PersonalUnsetNote />
      </section>
    );

  return (
    <section className="col gd-screen gd-screen--member">
      <div className="gd-journal">
        {history.isPending ? (
          <GardenSkeleton />
        ) : !history.data ? (
          <div className="gd-first" role="status">
            <HoondokMascot pose="rest" size={72} />
            <h2>기록을 불러오지 못했어요</h2>
            <p>연결을 확인하고 다시 시도해 주세요. 모아 보기는 계속 이용할 수 있어요.</p>
            <HoondokButton variant="line" isSmall onClick={() => void history.refetch()}>
              다시 시도
            </HoondokButton>
          </div>
        ) : (
          <WeekPastSection key={user.id} userId={user.id} history={history} />
        )}
      </div>

      {/* 주간 기록이 비어 있거나 실패해도 다른 종류의 기록은 그대로 연다. */}
      <div className="gd-library">
        <CollectionsSection />
        <ThemeGardenSections />
        <PersonalUnsetNote />
      </div>
    </section>
  );
}
