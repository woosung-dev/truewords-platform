import { ApiError } from "@truewords/api-client-ts";
import type { InquiryInput, InquiryReceipt } from "@truewords/api-client-ts/types";
import { CheckCircle, Undo2 } from "lucide-react";
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { hoondokRequest } from "../api-client";

type Point = [number, number];
const tools = ["사각형", "펜", "형광펜", "가리기"] as const;
type Mark = { tool: (typeof tools)[number]; points: Point[] };
function draw(canvas: HTMLCanvasElement, source: HTMLCanvasElement, marks: Mark[]) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(source, 0, 0);
  ctx.lineJoin = ctx.lineCap = "round";
  const size = Math.max(2, source.width / 360);
  for (const { tool, points } of marks) {
    const [x, y] = points[0],
      [endX, endY] = points[points.length - 1];
    ctx.strokeStyle = "#ed3615";
    ctx.lineWidth = size;
    if (tool === "가리기") {
      ctx.fillStyle = "#191919";
      ctx.fillRect(x, y, endX - x, endY - y);
    } else if (tool === "사각형") {
      ctx.strokeRect(x, y, endX - x, endY - y);
    } else {
      if (tool === "형광펜") {
        ctx.strokeStyle = "rgba(255,218,0,.48)";
        ctx.lineWidth = size * 6;
      }
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (const p of points) ctx.lineTo(...p);
      ctx.stroke();
    }
  }
}
function Editor({
  source,
  save,
  cancel,
}: {
  source: HTMLCanvasElement;
  save: (data: string) => void;
  cancel: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef<Mark | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [tool, setTool] = useState<Mark["tool"]>("사각형");
  const [error, setError] = useState(false);
  useLayoutEffect(() => {
    if (canvas.current) draw(canvas.current, source, marks);
  }, [source, marks]);
  function handle(event: PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary) return;
    const node = event.currentTarget,
      r = node.getBoundingClientRect();
    const point: Point = [
      ((event.clientX - r.left) * source.width) / r.width,
      ((event.clientY - r.top) * source.height) / r.height,
    ];
    if (event.type === "pointerdown") {
      node.setPointerCapture(event.pointerId);
      current.current = { tool, points: [point] };
      return;
    }
    const mark = current.current;
    if (!mark) return;
    mark.points.push(point);
    if (event.type === "pointermove") {
      draw(node, source, [...marks, mark]);
      return;
    }
    current.current = null;
    if (event.type === "pointerup") setMarks([...marks, mark]);
    else draw(node, source, marks);
  }
  function attach() {
    if (!canvas.current) return;
    draw(canvas.current, source, marks);
    for (const quality of [0.87, 0.7, 0.5]) {
      const data = canvas.current.toDataURL("image/jpeg", quality).split(",")[1];
      if (data && data.length <= 1400000) {
        save(data);
        return;
      }
    }
    setError(true);
  }
  return (
    <div className="oh-form oh-editor">
      <p>궁금한 곳에 네모를 그려 주세요. 이름 같은 개인정보는 ‘가리기’로 덮어 주세요.</p>
      <div className="oh-tools">
        {tools.map((t) => (
          <button type="button" key={t} aria-pressed={t === tool} onClick={() => setTool(t)}>
            {t}
          </button>
        ))}
        <button
          type="button"
          aria-label="실행 취소"
          disabled={!marks.length}
          onClick={() => setMarks(marks.slice(0, -1))}
        >
          <Undo2 size={18} />
        </button>
      </div>
      <canvas
        aria-label="화면에 드래그해서 표시하기"
        ref={canvas}
        width={source.width}
        height={source.height}
        onPointerDown={handle}
        onPointerMove={handle}
        onPointerUp={handle}
        onPointerCancel={handle}
      />
      {error && <p role="alert">이미지가 너무 커요. 화면 없이 문의해 주세요.</p>}
      <div className="oh-actions">
        <button type="button" onClick={cancel}>
          취소
        </button>
        <button className="btn btn-primary" type="button" onClick={attach}>
          표시 마치기
        </button>
      </div>
    </div>
  );
}

export function Feedback({
  onDirtyChange,
}: {
  /** 보내지 않은 글이나 표시한 화면이 있는지 — 창이 닫기 전에 묻는다 */
  onDirtyChange: (isDirty: boolean) => void;
}) {
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [image, setImage] = useState<string>();
  const [kind, setKind] = useState<InquiryInput["kind"]>("question");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const isDirty = !sent && (message.trim() !== "" || image !== undefined || source !== null);
  useEffect(() => {
    onDirtyChange(isDirty);
    return () => onDirtyChange(false);
  }, [isDirty, onDirtyChange]);
  async function capture() {
    setBusy(true);
    setError("");
    try {
      const render = (await import("html2canvas-pro")).default;
      setSource(
        await render(document.documentElement, {
          x: scrollX,
          y: scrollY,
          width: innerWidth,
          height: innerHeight,
          scale: Math.min(2, 1800 / Math.max(innerWidth, innerHeight)),
          logging: false,
          // 문의 화면에 계정 정보와 작성 중인 입력값을 담지 않는다.
          onclone: (doc) => {
            for (const field of doc.querySelectorAll("input,textarea,[contenteditable=true]")) {
              (field as HTMLElement).style.setProperty("visibility", "hidden", "important");
            }
          },
          ignoreElements: (el) =>
            el.tagName === "NEXTJS-PORTAL" || el.tagName === "DIALOG" || el.hasAttribute("data-html2canvas-ignore"),
        }),
      );
    } catch {
      setError("화면을 담지 못했어요. 글만 보내셔도 돼요.");
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (busy || !message.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await hoondokRequest<InquiryReceipt>("/hoondok/inquiries", {
        method: "POST",
        body: JSON.stringify({ kind, message: message.trim(), image } satisfies InquiryInput),
      });
      if (!result?.id) throw Error();
      setSent(true);
    } catch (error) {
      // 사진 보관 한도에 닿으면 서버가 사진만 거절한다 — 글은 보낼 수 있다고 알린다.
      const photoRefused = image && error instanceof ApiError && error.status === 503;
      setError(
        photoRefused
          ? "지금은 사진을 받을 수 없어요. 사진을 빼고 보내 주세요."
          : "접수하지 못했어요. 잠시 후 다시 시도해 주세요.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (sent)
    return (
      <div className="oh-form" role="status">
        <CheckCircle />
        <b>운영팀에 전달했어요.</b>의견을 남겨 주셔서 고맙습니다.
      </div>
    );
  if (source)
    return (
      <Editor
        source={source}
        cancel={() => setSource(null)}
        save={(data) => {
          setImage(data);
          setSource(null);
        }}
      />
    );
  return (
    <form
      className="oh-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="oh-tools">
        {(
          [
            ["question", "질문"],
            ["problem", "오류 신고"],
            ["idea", "개선 제안"],
          ] as const
        ).map(([key, title]) => (
          <button key={key} type="button" disabled={busy} aria-pressed={kind === key} onClick={() => setKind(key)}>
            {title}
          </button>
        ))}
      </div>
      <div className="oh-pick">
        {image ? (
          <>
            <img alt="보낼 화면 미리보기" src={"data:image/jpeg;base64," + image} />
            <div>
              <b>
                <CheckCircle size={18} />
                표시한 화면을 함께 보내요
              </b>
              <div className="oh-actions">
                <button type="button" disabled={busy} onClick={capture}>
                  다시 표시
                </button>
                <button type="button" disabled={busy} onClick={() => setImage(undefined)}>
                  화면 빼기
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <span className="oh-pick-sample" aria-hidden="true" />
            <div>
              <b>어느 부분인지 짚어 주세요</b>
              <p>보던 화면이 자동으로 담겨요. 궁금한 곳에 네모만 그리면 돼요.</p>
            </div>
            <button className="btn btn-line" disabled={busy} type="button" onClick={capture}>
              보던 화면에 표시하기
            </button>
            <small>글만 보내셔도 돼요</small>
          </>
        )}
      </div>
      <label>
        어떤 점이 궁금하거나 불편하셨나요?
        <textarea
          disabled={busy}
          maxLength={1000}
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="내용을 적어 주세요 (최대 1,000자)"
        />
      </label>
      <small>글과 표시한 화면은 운영팀이 확인해요. 개인정보는 가려 주세요. 개별 답변은 드리지 않아요.</small>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary" disabled={busy || !message.trim()}>
        {busy ? "처리 중…" : "운영팀에 보내기"}
      </button>
    </form>
  );
}
