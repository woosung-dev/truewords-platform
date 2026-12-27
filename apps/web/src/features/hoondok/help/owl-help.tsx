"use client";

import {
  ArrowRight,
  BookHeart,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  MessageCircleQuestion,
  MessagesSquare,
  Search,
  X,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLeaveGuard } from "@/components/hoondok";
import { dismissHandlers } from "@/components/hoondok/dialog-sheet";
import { Feedback } from "./feedback";

const HELP_ICON = "/hoondok/mascot/owl-help.webp";

const choices = [
  {
    icon: BookHeart,
    title: "오늘 훈독하기",
    summary: "오늘의 말씀을 3분 또는 7분 동안 새겨요.",
    selector: ".hd-home__go",
    action: "훈독 시작하기",
    hint: "3분은 새김과 기도, 7분은 발견과 적용까지 함께해요. 지금 선택한 시간으로 시작할 수 있어요.",
  },
  {
    icon: BookOpen,
    title: "말씀 읽기",
    summary: "책을 고르거나 읽던 곳부터 이어가요.",
    selector: ".mission__link, .nav__item[href='/library']",
    action: "말씀 서고 열기",
    hint: "말씀 서고에서 책과 목차를 골라 보세요. 읽던 곳이 있다면 홈에서 바로 이어 읽을 수 있어요.",
  },
  {
    icon: Search,
    title: "말씀 검색하기",
    summary: "단어나 지금 겪는 상황으로 찾아요.",
    selector: ".appbar .icon-btn--search, .nav__search",
    action: "말씀 검색 열기",
    hint: "‘가족과 갈등이 있을 때’처럼 상황을 입력해 보세요. 의미 탭에서 비슷한 뜻의 말씀을 찾을 수 있어요.",
  },
  {
    icon: MessageCircleQuestion,
    title: "AI에게 질문하기",
    summary: "궁금한 점을 묻고 근거 말씀을 살펴봐요.",
    selector: ".nav__item[href='/ask']",
    action: "AI 질문 열기",
    hint: "다른 식구들의 공개 질문을 먼저 살펴볼 수 있어요. 직접 질문하려면 로그인해 주세요.",
  },
];
type Choice = (typeof choices)[number];
function findButton(choice: Choice) {
  return Array.from(document.querySelectorAll<HTMLElement>(choice.selector)).find(
    (el) => el.getClientRects().length > 0,
  );
}
const seenKey = "hoondok.owl.welcome";
export function OwlHelp() {
  const path = usePathname();
  const [pending, setPending] = useState<Choice | null>(null);
  if (path === "/start" || path === "/onboarding" || path.startsWith("/onboarding/")) return null;
  return (
    <PageHelp
      key={path}
      home={path === "/"}
      isFooter={
        path === "/garden" ||
        path === "/settings" ||
        path === "/bookmarks" ||
        path.startsWith("/bookmarks/collections/")
      }
      pending={pending}
      setPending={setPending}
    />
  );
}

function PageHelp({
  home,
  isFooter,
  pending,
  setPending,
}: {
  home: boolean;
  isFooter: boolean;
  pending: Choice | null;
  setPending: (choice: Choice | null) => void;
}) {
  const router = useRouter();
  const [fallback, setFallback] = useState<Choice | null>(null);
  const [hint, setHint] = useState(false);
  const [screen, setScreen] = useState<"home" | "guide" | "feedback" | null>(null);
  const [step, setStep] = useState<Choice | null>(null);
  const [error, setError] = useState(false);
  const [isWriting, setIsWriting] = useState(false);
  const guard = useLeaveGuard({
    isDirty: isWriting,
    title: "쓰던 의견을 지우고 나갈까요?",
    body: "아직 보내지 않은 글과 표시한 화면이 사라져요. 되돌릴 수 없어요.",
    onBack: () => close(),
  });
  useEffect(() => {
    if (!home || !pending) return;
    let timer: number;
    let remaining = 50;
    function start(choice: Choice) {
      if (findButton(choice)) {
        setStep(choice);
        setPending(null);
        return;
      }
      if (--remaining) {
        timer = window.setTimeout(() => start(choice), 100);
        return;
      }
      setPending(null);
      setScreen("guide");
      setError(true);
    }
    start(pending);
    return () => window.clearTimeout(timer);
  }, [home, pending, setPending]);

  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstVisit = useRef(false);
  const arrivedForGuide = useRef(Boolean(pending));
  useEffect(() => {
    if (!home || arrivedForGuide.current) return;
    try {
      if (!firstVisit.current && localStorage.getItem(seenKey)) return;
      firstVisit.current = true;
    } catch {
      return;
    }
    setHint(true);
    try {
      localStorage.setItem(seenKey, "1");
    } catch {}
    const end = setTimeout(() => setHint(false), 14800);
    return () => {
      clearTimeout(end);
    };
  }, [home]);
  useLayoutEffect(() => {
    if (screen) {
      dialog.current?.showModal();
      heading.current?.focus();
    }
  }, [screen]);
  function close(restore = true) {
    setStep(null);
    setScreen(null);
    setFallback(null);
    setError(false);
    if (restore) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  /** 닫기 버튼·Esc·폰의 뒤로 가기 — 쓰던 의견이 있으면 묻는다 */
  const requestClose = () => guard.requestLeave(() => close());
  function guide(choice: Choice) {
    if (!findButton(choice)) {
      if (!home) {
        setFallback(choice);
        return;
      }
      setError(true);
      return;
    }
    setScreen(null);
    setStep(choice);
  }
  return (
    <>
      <div
        className="oh-launch"
        data-footer={isFooter || undefined}
        hidden={!!screen || !!step}
        data-html2canvas-ignore=""
      >
        {hint && (
          <div className="oh-hint">
            <button type="button" onClick={() => trigger.current?.click()}>
              처음 오셨나요? 길을 안내할게요
            </button>
            <button type="button" aria-label="말풍선 닫기" onClick={() => setHint(false)}>
              <X size={16} />
            </button>
          </div>
        )}
        <button
          type="button"
          ref={trigger}
          className="oh-face"
          aria-haspopup="dialog"
          aria-label="부엉이 도우미 열기"
          onClick={() => {
            setPending(null);
            setHint(false);
            setScreen("home");
          }}
        >
          <img src={HELP_ICON} alt="" width="54" height="54" />
          <span>도움</span>
        </button>
        {isFooter && <span className="oh-beta">독립 운영 베타</span>}
      </div>
      {screen && (
        <dialog
          className="oh-dialog"
          ref={dialog}
          aria-labelledby="oh-title"
          data-html2canvas-ignore=""
          onCancel={(event) => dismissHandlers(requestClose).onCancel(event)}
          onClose={(event) => dismissHandlers(requestClose).onClose(event)}
        >
          <header>
            {screen === "home" ? (
              <img src={HELP_ICON} width="36" height="36" alt="" />
            ) : (
              <button
                type="button"
                aria-label="뒤로"
                onClick={() =>
                  guard.requestLeave(() => {
                    setScreen("home");
                    setFallback(null);
                    setError(false);
                  })
                }
              >
                <ChevronLeft />
              </button>
            )}
            <h2 id="oh-title" tabIndex={-1} ref={heading}>
              {screen === "home" ? "훈독 도우미" : screen === "guide" ? "처음 이용하기" : "질문과 의견"}
            </h2>
            <button className="oh-close" type="button" aria-label="도우미 닫기" onClick={requestClose}>
              <X />
            </button>
          </header>
          {screen === "home" ? (
            <>
              <div className="oh-intro">
                <div>
                  안녕하세요, 훈독 부엉이예요.
                  <strong>
                    무엇을
                    <br />
                    도와드릴까요?
                  </strong>
                </div>
                <img src="/hoondok/mascot/owl-welcome-512.webp" width="94" height="94" alt="" />
              </div>
              <div className="oh-list">
                <button
                  type="button"
                  onClick={() => {
                    setPending(null);
                    setScreen("guide");
                  }}
                >
                  <Compass />
                  <span>
                    처음인데, 뭘 하면 될까요?<small>시작할 곳을 화면에서 짚어 드려요.</small>
                  </span>
                  <ChevronRight />
                </button>
                <button type="button" onClick={() => setScreen("feedback")}>
                  <MessagesSquare />
                  <span>
                    질문이나 의견이 있어요<small>보던 화면에서 어디인지 짚어 보낼 수 있어요.</small>
                  </span>
                  <ChevronRight />
                </button>
              </div>
            </>
          ) : screen === "guide" ? (
            <div className="oh-list">
              {fallback ? (
                <>
                  <p>{fallback.title} 안내를 홈에서 이어갈 수 있어요. 작성 중인 내용이 있다면 먼저 저장해 주세요.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setPending(fallback);
                      close(false);
                      router.push("/");
                    }}
                  >
                    홈에서 안내받기
                    <ArrowRight />
                  </button>
                  <button type="button" onClick={() => setFallback(null)}>
                    현재 화면에 머무르기
                  </button>
                </>
              ) : (
                <>
                  <p>오늘은 어떻게 시작하고 싶으세요? 처음이라면 짧은 3분 훈독을 추천해요.</p>
                  {choices.map((c) => (
                    <button key={c.title} type="button" onClick={() => guide(c)}>
                      <c.icon />
                      <span>
                        {c.title}
                        <small>{c.summary}</small>
                      </span>
                      <ChevronRight />
                    </button>
                  ))}
                  {error && <p role="alert">지금은 이 버튼이 보이지 않아요. 잠시 후 다시 시도해 주세요.</p>}
                </>
              )}
            </div>
          ) : (
            <Feedback onDirtyChange={setIsWriting} />
          )}
        </dialog>
      )}
      {guard.confirm}
      {step && (
        <Spotlight
          choice={step}
          close={close}
          back={() => {
            setStep(null);
            setScreen("guide");
          }}
        />
      )}
    </>
  );
}

function Spotlight({ choice, close, back }: { choice: Choice; close: (restore?: boolean) => void; back: () => void }) {
  const ring = useRef<HTMLDivElement>(null),
    card = useRef<HTMLDivElement>(null);
  const target = findButton(choice);
  const label = target?.textContent?.trim();
  const daily = choice === choices[0];
  const action =
    daily && label
      ? label
      : choice === choices[1] && target?.getAttribute("href") !== "/library"
        ? "이어서 읽기"
        : choice.action;
  useLayoutEffect(() => {
    const frame = ring.current,
      panel = card.current;
    if (!target || !frame || !panel) {
      back();
      return;
    }
    const layout = () => {
      if (!target.isConnected || !target.getClientRects().length) {
        back();
        return;
      }
      const r = target.getBoundingClientRect(),
        h = panel.offsetHeight,
        w = panel.offsetWidth;
      const top = r.bottom + 14 + h < innerHeight ? r.bottom + 14 : r.top - h - 14;
      Object.assign(frame.style, {
        top: `${r.top}px`,
        left: `${r.left}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
      });
      Object.assign(panel.style, {
        left: `${Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2))}px`,
        top: `${Math.max(8, top)}px`,
      });
    };
    target.scrollIntoView({ block: "center", behavior: "instant" });
    layout();
    panel.querySelector<HTMLButtonElement>("footer button:last-of-type")?.focus({ preventScroll: true });
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onEscape);
    window.addEventListener("resize", layout);
    window.addEventListener("scroll", layout, true);
    const leave = () => close(false);
    target.addEventListener("click", leave);
    return () => {
      window.removeEventListener("keydown", onEscape);
      window.removeEventListener("resize", layout);
      window.removeEventListener("scroll", layout, true);
      target.removeEventListener("click", leave);
    };
  }, [target, back, close]);
  return (
    <div className="oh-spot">
      <div ref={ring} className="oh-ring" />
      <div role="dialog" aria-label={choice.title} ref={card} className="oh-coach">
        <header>
          <img width="36" height="36" src={HELP_ICON} alt="" />
          <b>{choice.title}</b>
          <button className="oh-close" type="button" onClick={() => close()} aria-label="안내 닫기">
            <X />
          </button>
        </header>
        <p>
          {action === "오늘 기록 보기"
            ? "오늘 훈독을 마쳤어요. 오늘 새긴 말씀과 기록을 다시 볼 수 있어요."
            : action === "이어 하기"
              ? "마치지 않은 훈독을 이어갈 수 있어요."
              : choice.hint}
        </p>
        <footer>
          <button type="button" onClick={back}>
            다른 안내
          </button>
          <button type="button" className="btn btn-primary" onClick={() => target?.click()}>
            {action}
            <ArrowRight size={18} />
          </button>
        </footer>
      </div>
    </div>
  );
}
