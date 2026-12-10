"use client";

import { useEffect } from "react";

export function AdminDocumentTitle({ title }: { title: string }) {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${title} | TrueWords 관리자`;
    return () => {
      document.title = previousTitle;
    };
  }, [title]);

  return null;
}
