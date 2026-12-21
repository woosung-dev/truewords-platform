"use client";

import { Search, X } from "lucide-react";
import { useRef } from "react";

/** 검색어와 일치한 말씀은 이 탭의 메모리 안에서만 다룬다. */
export function matchesCard(query: string, text: string, source: string, title: string) {
  const needle = query.trim().normalize().toLowerCase();
  return !needle || [text, source, title].some((part) => part.normalize().toLowerCase().includes(needle));
}

export function BookmarkSearch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="bks-search">
      <Search size={18} aria-hidden="true" />
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button
          type="button"
          aria-label="검색어 지우기"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
        >
          <X size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
