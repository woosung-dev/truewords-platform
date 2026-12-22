import { FolderOpen, Images, LibraryBig } from "lucide-react";
import Link from "next/link";
import { photoSrc } from "../../cards/look";
import { isHoondokCardsEnabled } from "../../flag";
import { recordsHref } from "../../records/records";

const records = [
  { kind: "bookmarks", label: "말씀 카드", name: "나의 말씀 카드", href: "/bookmarks" },
  { kind: "past", label: "지난 훈독", name: "지난 훈독", href: "/garden/past" },
  { kind: "marked", label: "북마크", name: "북마크", href: recordsHref({ tab: "bookmark" }) },
  { kind: "marks", label: "밑줄·노트", name: "나의 기록 · 밑줄·노트", href: "/records" },
  { kind: "notes", label: "나의 한 줄", name: "나의 한 줄", href: "/records/notes" },
] as const;

// 표지 두 장은 앱의 공용 사진이다. 정원에 꽂힌 주가 없어도 기록으로 바로 갈 수 있다.
function RecordIcon({ kind }: { kind: (typeof records)[number]["kind"] }) {
  return (
    <span className={`gd-object gd-object--${kind}`} aria-hidden="true">
      {kind === "bookmarks" ? (
        <>
          <span style={{ backgroundImage: `url(${photoSrc("field")})` }} />
          <span style={{ backgroundImage: `url(${photoSrc("sunlit")})` }} />
        </>
      ) : (
        <>
          <span />
          <span />
        </>
      )}
    </span>
  );
}

export function CollectionsSection() {
  const cards = isHoondokCardsEnabled();
  return (
    <section className="gd-collections" aria-labelledby="gd-collections-title">
      <h2 className="sect__title" id="gd-collections-title">
        모아 보기
      </h2>
      <div className="gd-tools">
        {records.map(({ kind, href, name, label }) =>
          kind === "bookmarks" && !cards ? null : (
            <Link key={kind} href={href} aria-label={name}>
              <RecordIcon kind={kind} />
              {label}
            </Link>
          ),
        )}
      </div>
      {cards && (
        <nav className="gd-shelf" aria-label="말씀 카드 바로가기">
          <span>나의 말씀 카드</span>
          <Link href="/bookmarks">
            <LibraryBig size={18} aria-hidden="true" />
            책장
          </Link>
          <Link href="/bookmarks?filter=collections">
            <FolderOpen size={18} aria-hidden="true" />
            모음
          </Link>
          <Link href="/bookmarks?filter=shared">
            <Images size={18} aria-hidden="true" />내 카드
          </Link>
        </nav>
      )}
    </section>
  );
}
