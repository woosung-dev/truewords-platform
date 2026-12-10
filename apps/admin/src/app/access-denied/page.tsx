"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { AdminEntry } from "@/components/admin-entry";
import { buttonVariants } from "@/components/ui/button";
import { WEB_ORIGIN } from "@/lib/origins";

export default function AccessDeniedPage() {
  return (
    <AdminEntry
      title="관리자 권한이 필요합니다"
      description="이 계정은 사용자 웹을 이용할 수 있습니다. 관리자 화면을 열려면 권한이 있는 계정으로 다시 로그인하세요."
    >
      <div className="grid gap-2 border-t pt-5">
        <Link href="/login" className={buttonVariants({ className: "h-11" })}>
          다른 계정으로 로그인
        </Link>
        <a href={WEB_ORIGIN} className={buttonVariants({ variant: "ghost", className: "h-11" })}>
          사용자 웹으로 이동 <ArrowUpRight aria-hidden="true" />
        </a>
      </div>
    </AdminEntry>
  );
}
