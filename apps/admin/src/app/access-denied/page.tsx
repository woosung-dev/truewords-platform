"use client";

import Link from "next/link";
import { AdminEntry } from "@/components/admin-entry";
import { buttonVariants } from "@/components/ui/button";
import { WEB_ORIGIN } from "@/lib/origins";

export default function AccessDeniedPage() {
  return (
    <AdminEntry title="관리자 권한이 필요합니다" description="현재 계정은 사용자 웹에서 이용할 수 있습니다.">
      <div className="grid gap-2.5">
        <Link href="/login" className={buttonVariants({ className: "h-11" })}>
          다른 계정으로 로그인
        </Link>
        <a href={WEB_ORIGIN} className={buttonVariants({ variant: "outline", className: "h-11" })}>
          사용자 웹으로 이동
        </a>
      </div>
    </AdminEntry>
  );
}
