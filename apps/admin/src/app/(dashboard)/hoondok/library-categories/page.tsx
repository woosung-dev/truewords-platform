"use client";

import { AdminPageHeader } from "@/components/admin-page-header";
import { CategoryList } from "@/features/hoondok/library-categories/category-list";

/** API-HD-148~151 서고 분류. 사용자 서고의 책 묶음 칩을 관리자가 정한다. */
export default function LibraryCategoriesPage() {
  return (
    <div className="space-y-5 page-wide">
      <AdminPageHeader
        title="서고 분류"
        description="사용자 서고에서 책을 묶어 보는 분류를 만들어요. 책 하나는 분류 하나에만 들어가고, 책 이름과 표지는 '훈독 권리'에서 관리해요."
      />
      <CategoryList />
    </div>
  );
}
