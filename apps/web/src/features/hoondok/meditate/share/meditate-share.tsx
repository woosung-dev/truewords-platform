"use client";

// 마침 화면의 "훈독 나눔" (API-HD-087·088). 나눔은 고른 사람만 한다 — 기본은 아무것도 켜지 않은 상태이고,
// 밑줄·발견·실천 가운데 켠 항목만 보낸다. 이름도 켤 때만 보이고 기본은 "익명의 식구"다.
// 다른 식구의 나눔은 오늘 네 단계를 마친 기록이 서버에 있는 로그인 사용자에게만 서버가 내준다(화면에서 가리지 않는다).
import { LockIcon } from "@phosphor-icons/react/dist/ssr/Lock";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import Link from "next/link";
import { useId, useState } from "react";
import { HoondokButton } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { MEDITATE_SHARE_MINE_KEY, MEDITATE_SHARES_KEY } from "../../query-keys";
import { markKeepIntent } from "../guest-draft";
import { type MeditationShareItem, type MyMeditationShare, shareAPI } from "./api";

// 서버 한도(API-HD-088)에 맞춘다 — 밑줄은 5개·200자까지
const MARK_ITEMS = 5;
const MARK_CHARS = 200;

export type ShareSource = { marked: string[]; find: string | null; act: string | null };

const clip = (text: string) => (text.length > MARK_CHARS ? `${text.slice(0, MARK_CHARS - 1)}…` : text);

export function MeditateShare({
  contentId,
  source,
  isRecorded,
}: {
  contentId: string;
  source: ShareSource;
  /** 오늘 완료가 서버에 남았는지 — 바뀌면 목록을 다시 읽는다(잠금이 풀린다) */
  isRecorded: boolean;
}) {
  const { user, isLoading } = useCurrentUser();
  const headId = useId();
  return (
    <section className="md-nanum" aria-labelledby={headId}>
      <h3 id={headId} className="md-nanum__h">
        훈독 나눔
      </h3>
      {isLoading ? null : user ? (
        <MyShare contentId={contentId} source={source} userId={user.id} />
      ) : (
        <p className="md-nanum__note">
          <Link href={onboardingHref("/meditate")} onClick={markKeepIntent}>
            로그인하고 오늘 훈독 간직하기
          </Link>
          <br />
          밑줄과 적은 글은 내 계정에 저장돼요. 직접 골라 나누기 전까지는 나만 볼 수 있어요.
        </p>
      )}
      <Feed userId={user?.id ?? null} isRecorded={isRecorded} />
    </section>
  );
}

function MyShare({ contentId, source, userId }: { contentId: string; source: ShareSource; userId: string }) {
  const queryClient = useQueryClient();
  const mine = useQuery({ queryKey: [...MEDITATE_SHARE_MINE_KEY, userId], queryFn: shareAPI.mine, retry: false });
  const [isEditing, setIsEditing] = useState(false);
  const [error, setError] = useState("");
  const refresh = (data: MyMeditationShare) => {
    queryClient.setQueryData([...MEDITATE_SHARE_MINE_KEY, userId], data);
    void queryClient.invalidateQueries({ queryKey: MEDITATE_SHARES_KEY });
  };
  const put = useMutation({
    mutationFn: shareAPI.put,
    onSuccess: (data) => {
      setError("");
      setIsEditing(false);
      refresh(data);
    },
    onError: (e) =>
      setError(
        e instanceof ApiError && e.status === 409
          ? "오늘 훈독 기록이 아직 저장되지 않았어요. 잠시 뒤 다시 눌러 주세요"
          : "나누지 못했어요. 잠시 뒤 다시 눌러 주세요",
      ),
  });
  const remove = useMutation({
    mutationFn: shareAPI.remove,
    onSuccess: () => {
      setError("");
      refresh({ share: null, show_name: false, is_hidden: false });
    },
    onError: () => setError("내리지 못했어요. 잠시 뒤 다시 눌러 주세요"),
  });

  if (mine.isPending) return null;
  const current = mine.data?.share ?? null;
  if (current && !isEditing) {
    return (
      <div className="md-nanum__mine">
        <p className="md-nanum__k">
          내 나눔 · {mine.data?.show_name ? "이름과 함께" : "익명으로"} 나눴어요
          {mine.data?.is_hidden && (
            <span className="md-nanum__warn"> · 운영 원칙에 따라 다른 식구에게는 보이지 않아요</span>
          )}
        </p>
        <ShareCard item={current} />
        <div className="md-nanum__acts">
          <HoondokButton variant="line" onClick={() => setIsEditing(true)}>
            고치기
          </HoondokButton>
          <HoondokButton variant="line" onClick={() => remove.mutate()} disabled={remove.isPending}>
            나눔 내리기
          </HoondokButton>
        </div>
        <p className="md-nanum__err" role="alert">
          {error}
        </p>
      </div>
    );
  }
  return (
    <Composer
      key={current?.id ?? "new"}
      initial={current ? { item: current, showName: mine.data?.show_name ?? false } : null}
      source={source}
      isSaving={put.isPending}
      error={error}
      onCancel={current ? () => setIsEditing(false) : undefined}
      onSubmit={(input) => put.mutate({ content_id: contentId, ...input })}
    />
  );
}

type Picks = { marked: boolean; find: boolean; act: boolean; showName: boolean };

function Composer({
  initial,
  source,
  isSaving,
  error,
  onCancel,
  onSubmit,
}: {
  initial: { item: MeditationShareItem; showName: boolean } | null;
  source: ShareSource;
  isSaving: boolean;
  error: string;
  onCancel?: () => void;
  onSubmit: (input: { marked: string[]; find_text: string; act_text: string; show_name: boolean }) => void;
}) {
  const marked = source.marked.slice(0, MARK_ITEMS).map(clip);
  // 처음 나눌 때는 아무것도 켜지 않는다. 고칠 때는 이미 나눈 항목을 켠 채로 연다
  const [picks, setPicks] = useState<Picks>(() => ({
    marked: Boolean(initial && initial.item.marked.length > 0 && marked.length > 0),
    find: Boolean(initial?.item.find_text && source.find),
    act: Boolean(initial?.item.act_text && source.act),
    showName: initial?.showName ?? false,
  }));
  const toggle = (key: keyof Picks) => setPicks((p) => ({ ...p, [key]: !p[key] }));
  const hasAny = marked.length > 0 || Boolean(source.find) || Boolean(source.act);
  if (!hasAny) {
    return (
      <p className="md-nanum__note">오늘은 나눌 밑줄·발견·실천이 없어요. 다른 식구의 나눔은 아래에서 볼 수 있어요.</p>
    );
  }
  const input = {
    marked: picks.marked ? marked : [],
    find_text: picks.find && source.find ? source.find : "",
    act_text: picks.act && source.act ? source.act : "",
    show_name: picks.showName,
  };
  const isEmpty = !(input.marked.length || input.find_text || input.act_text);
  return (
    <form
      className="md-nanum__form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isEmpty) onSubmit(input);
      }}
    >
      <p className="md-nanum__note">
        나눌 것만 골라 주세요. 오늘 훈독을 마친 식구들에게 보이고, 언제든 내릴 수 있어요.
      </p>
      <fieldset className="md-nanum__picks">
        <legend className="sr-only">나눌 항목</legend>
        {marked.length > 0 && (
          <Pick
            label={`내 밑줄 ${marked.length}개`}
            detail={marked[0]}
            isOn={picks.marked}
            onChange={() => toggle("marked")}
          />
        )}
        {source.find && <Pick label="발견" detail={source.find} isOn={picks.find} onChange={() => toggle("find")} />}
        {source.act && <Pick label="실천" detail={source.act} isOn={picks.act} onChange={() => toggle("act")} />}
        <Pick
          label="이름 함께 보이기"
          detail="끄면 “익명의 식구”로 보여요"
          isOn={picks.showName}
          onChange={() => toggle("showName")}
        />
      </fieldset>
      <div className="md-nanum__acts">
        {onCancel && (
          <HoondokButton type="button" variant="line" onClick={onCancel}>
            그만두기
          </HoondokButton>
        )}
        <HoondokButton type="submit" variant="primary" disabled={isEmpty || isSaving}>
          {initial ? "고쳐 나누기" : "나누기"}
        </HoondokButton>
      </div>
      <p className="md-nanum__err" role="alert">
        {error}
      </p>
    </form>
  );
}

function Pick({
  label,
  detail,
  isOn,
  onChange,
}: {
  label: string;
  detail: string;
  isOn: boolean;
  onChange: () => void;
}) {
  return (
    <label className="md-nanum__pick">
      <input type="checkbox" checked={isOn} onChange={onChange} />
      <span>
        <b>{label}</b>
        <small>{detail}</small>
      </span>
    </label>
  );
}

function Feed({ userId, isRecorded }: { userId: string | null; isRecorded: boolean }) {
  const feed = useInfiniteQuery({
    queryKey: [...MEDITATE_SHARES_KEY, userId, isRecorded],
    queryFn: ({ pageParam }) => shareAPI.feed(pageParam ?? undefined),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    retry: false,
  });
  if (feed.isPending) return null;
  if (feed.isError) {
    return (
      <p className="md-nanum__note">
        나눔을 불러오지 못했어요.{" "}
        <button type="button" className="md-nanum__retry" onClick={() => void feed.refetch()}>
          다시 불러오기
        </button>
      </p>
    );
  }
  const first = feed.data.pages[0];
  if (!first.is_unlocked) {
    return (
      <div className="md-nanum__locked">
        <LockIcon size={24} aria-hidden="true" />
        <p>
          {first.count > 0 ? `오늘 ${first.count}명이 나눴어요. ` : ""}
          {userId
            ? "오늘 네 단계 훈독을 마치면 나눔을 볼 수 있어요"
            : "오늘 훈독을 계정에 간직하면 다른 식구의 나눔도 볼 수 있어요"}
        </p>
      </div>
    );
  }
  // 내 나눔은 위 "내 나눔" 칸에 이미 있으니 목록에서는 뺀다
  const items = feed.data.pages.flatMap((page) => page.items).filter((item) => !item.is_mine);
  if (items.length === 0) {
    return <p className="md-nanum__note">아직 다른 식구의 나눔이 없어요. 첫 나눔을 남겨 보세요.</p>;
  }
  return (
    <>
      <ul className="md-nanum__list" aria-label="식구들의 나눔">
        {items.map((item) => (
          <li key={item.id}>
            <ShareCard item={item} />
          </li>
        ))}
      </ul>
      {feed.hasNextPage && (
        <HoondokButton variant="line" onClick={() => void feed.fetchNextPage()} disabled={feed.isFetchingNextPage}>
          나눔 더 보기
        </HoondokButton>
      )}
    </>
  );
}

function ShareCard({ item }: { item: MeditationShareItem }) {
  return (
    <article className="md-nanum__card" data-mine={item.is_mine ? "" : undefined}>
      <p className="md-nanum__who">{item.is_mine ? `${item.author} · 나` : item.author}</p>
      {item.marked.map((text) => (
        <blockquote key={text} className="md-nanum__mark">
          {text}
        </blockquote>
      ))}
      {item.find_text && (
        <p className="md-nanum__line">
          <b>발견</b> {item.find_text}
        </p>
      )}
      {item.act_text && (
        <p className="md-nanum__line">
          <b>실천</b> {item.act_text}
        </p>
      )}
    </article>
  );
}
