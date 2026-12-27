"use client";

// 창이 아닌 긴 편집 화면에서, 저장하지 않은 내용이 있으면 떠나기 전에 한 번 묻는다(창은 components/unsaved-footer).
// 앱 안 링크·뒤로 가기·새로고침은 여기서 받는다. router.push·replace 는 가로챌 길이 없어 부르는 쪽이 requestLeave·leave 로 감싼다.
// 뒤로 가기는 처음 바꾼 순간 같은 주소로 기록 한 칸을 넣어 받는다. 나갈 때 그 칸을 먼저 되돌린다 — 남기면 뒤로 가기를 한 번 더 눌러야 한다.
import { Dialog } from "@base-ui/react/dialog";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";

const SLOT_KEY = "adminLeaveGuard";

/** 지금 자리가 넣어 둔 칸인가. provider 는 화면이 바뀌어도 살아 있어 따로 기억하지 않고 기록에서 읽는다 */
function isOnSlot(): boolean {
  return window.history.state?.[SLOT_KEY] === true;
}

function currentPath(): string {
  return window.location.pathname + window.location.search;
}

type LeaveGuard = {
  /** 나가기·값 버리기. 바꾼 것이 있으면 묻고, "저장하지 않기"를 골라야 action 을 부른다 */
  requestLeave: (action: () => void) => void;
  /** 묻지 않고 나간다(저장·등록·삭제를 마쳤을 때) */
  leave: (action: () => void) => void;
};

const LeaveGuardContext = createContext<LeaveGuard & { register: (discard: () => void) => () => void }>({
  requestLeave: (action) => action(),
  leave: (action) => action(),
  register: () => () => {},
});

export function useLeaveGuard({
  dirty = false,
  onDiscard,
}: {
  /** 처음 값과 달라 나가면 잃는 것이 있는가 */
  dirty?: boolean;
  /** "저장하지 않기"를 골랐을 때 action 보다 먼저 부른다. 저장된 값으로 되돌리거나 보관한 초안을 지운다 */
  onDiscard?: () => void;
} = {}): LeaveGuard {
  const { register, requestLeave, leave } = useContext(LeaveGuardContext);
  const discard = useEffectEvent(() => onDiscard?.());
  useEffect(() => {
    if (dirty) return register(() => discard());
  }, [dirty, register]);
  return { requestLeave, leave };
}

export function LeaveGuardProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, setPending] = useState<{ action: () => void } | null>(null);
  /** 바꾼 것이 있는 곳마다 하나씩. 값은 버릴 때 부를 함수다 */
  const dirtyForms = useRef(new Set<() => void>());
  /** 마지막으로 본 자리가 넣어 둔 칸이면 그 주소. 뒤로 가기로 그 칸이 빠졌는지 가린다 */
  const slotPath = useRef<string | null>(null);
  /** 칸을 되돌리는 중. 되돌리기는 비동기라 그사이 또 부르면 앞 화면까지 가 버린다 */
  const popping = useRef(false);
  const keepButton = useRef<HTMLButtonElement>(null);

  const pushSlot = useCallback(() => {
    // 되돌아올 때 브라우저가 스크롤을 옛 자리로 옮기지 않게 한다
    window.history.scrollRestoration = "manual";
    window.history.pushState({ [SLOT_KEY]: true }, "");
    slotPath.current = currentPath();
  }, []);

  const register = useCallback(
    (discard: () => void) => {
      dirtyForms.current.add(discard);
      if (!isOnSlot()) pushSlot();
      return () => {
        dirtyForms.current.delete(discard);
        // 묻는 동안 저장이 끝났거나 폼이 사라졌으면 묻던 것도 걷는다
        if (dirtyForms.current.size === 0) setPending(null);
      };
    },
    [pushSlot],
  );

  const leave = useCallback((action: () => void) => {
    if (popping.current) return;
    dirtyForms.current.clear();
    setPending(null);
    if (!isOnSlot()) {
      action();
      return;
    }
    popping.current = true;
    slotPath.current = null;
    // Next 라우터가 이 popstate 를 먼저 처리한 뒤에 action 을 부르도록 지금 등록한다
    window.addEventListener(
      "popstate",
      () => {
        popping.current = false;
        window.history.scrollRestoration = "auto";
        action();
      },
      { once: true },
    );
    window.history.back();
  }, []);

  const requestLeave = useCallback(
    (action: () => void) => {
      if (dirtyForms.current.size > 0) setPending({ action });
      else leave(action);
    },
    [leave],
  );

  // 새로고침했거나 묻지 않고 다른 화면으로 넘어갔으면 지금 자리를 다시 본다
  useEffect(() => {
    slotPath.current = isOnSlot() ? pathname + window.location.search : null;
    window.history.scrollRestoration = isOnSlot() ? "manual" : "auto";
  }, [pathname]);

  useEffect(() => {
    function onPopState() {
      const slotRemoved = !isOnSlot() && slotPath.current === currentPath();
      slotPath.current = isOnSlot() ? currentPath() : null;
      if (!slotRemoved) return;
      if (dirtyForms.current.size > 0) {
        pushSlot();
        setPending({ action: () => window.history.back() });
        return;
      }
      window.history.scrollRestoration = "auto";
      window.history.back();
    }
    function onClick(event: MouseEvent) {
      // 저장한 뒤에도 넣어 둔 칸은 되돌리고 나가야 하므로 바꾼 것이 없어도 받는다
      if (!isOnSlot() && dirtyForms.current.size === 0) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      // 본문 편집기 안의 링크는 눌러도 이동하지 않는다
      if (!(link instanceof HTMLAnchorElement) || link.isContentEditable) return;
      // 누르면 그 화면이 스스로 묻는 링크(공식 정성 목록의 이름)
      if (link.dataset.leaveGuard === "off") return;
      if (link.target === "_blank" || link.hasAttribute("download") || link.origin !== window.location.origin) return;
      event.preventDefault();
      if (link.pathname + link.search === currentPath()) {
        // 잃는 것이 없어 묻지 않는다. # 링크는 기록을 쌓지 않고 자리만 옮긴다 — 넣어 둔 칸이 맨 위에 있어야 되돌릴 수 있다
        const target = document.getElementById(link.hash.slice(1));
        target?.scrollIntoView();
        target?.focus({ preventScroll: true });
        return;
      }
      event.stopPropagation();
      const href = link.pathname + link.search + link.hash;
      // 같은 링크를 다시 눌러 링크가 하던 일을 그대로 한다. 계정 메뉴처럼 그사이 닫혀 사라졌으면 주소로 간다
      requestLeave(() => (link.isConnected ? link.click() : router.push(href)));
    }
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (dirtyForms.current.size > 0) event.preventDefault();
    }
    window.addEventListener("popstate", onPopState);
    window.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [pushSlot, requestLeave, router]);

  const guard = useMemo(() => ({ requestLeave, leave, register }), [requestLeave, leave, register]);

  function discardAndLeave() {
    if (!pending) return;
    for (const discard of dirtyForms.current) discard();
    leave(pending.action);
  }

  return (
    <LeaveGuardContext.Provider value={guard}>
      {children}
      <Dialog.Root open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <DialogContent role="alertdialog" initialFocus={keepButton} className="max-w-sm gap-5 p-6">
          <Dialog.Title className="text-base font-semibold">저장하지 않은 내용이 있습니다.</Dialog.Title>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              className="mr-auto text-destructive hover:text-destructive"
              onClick={discardAndLeave}
            >
              저장하지 않기
            </Button>
            <Button ref={keepButton} onClick={() => setPending(null)}>
              계속 고치기
            </Button>
          </div>
        </DialogContent>
      </Dialog.Root>
    </LeaveGuardContext.Provider>
  );
}
