"use client";

// 배경음 설정 시트 — 켜고 끄기와 곡 고르기. 곡을 누르면 바로 들어 볼 수 있다(시트가 열린 동안 미리듣기).
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { MusicNotesIcon } from "@phosphor-icons/react/dist/ssr/MusicNotes";
import { SpeakerSlashIcon } from "@phosphor-icons/react/dist/ssr/SpeakerSlash";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import { useId } from "react";
import { DialogSheet } from "@/components/hoondok";
import { handleSegmentKeyDown } from "@/features/hoondok/segmented-keyboard";
import type { Bgm } from "./use-bgm";

export function BgmSheet({ bgm, onClose }: { bgm: Bgm; onClose: () => void }) {
  const switchId = useId();
  const listId = useId();
  return (
    <DialogSheet title="배경음 설정" onClose={onClose}>
      <div className="md-bgm">
        <button type="button" className="md-ibtn md-sheet__x" onClick={onClose} aria-label="배경음 설정 닫기">
          <XIcon size={24} aria-hidden="true" />
        </button>
        <div className="md-bgm__switch">
          <label htmlFor={switchId}>훈독하는 동안 음악 틀기</label>
          <button
            id={switchId}
            type="button"
            role="switch"
            className="md-switch"
            aria-checked={bgm.prefs.isOn}
            onClick={() => bgm.setOn(!bgm.prefs.isOn)}
          />
        </div>
        <div className="md-bgm__list" role="radiogroup" aria-labelledby={listId} onKeyDown={handleSegmentKeyDown}>
          <p className="md-bgm__legend" id={listId}>
            곡 고르기 · 누르면 바로 들어 볼 수 있어요
          </p>
          {bgm.tracks.map((track) => {
            const isOn = bgm.prefs.isOn && bgm.track?.id === track.id;
            return (
              // biome-ignore lint/a11y/useSemanticElements: 버튼 모양 선택지에 radio 역할만 준다. input[type=radio] 로 바꾸면 선택지 컴포넌트를 새로 짜야 한다
              <button
                key={track.id}
                type="button"
                role="radio"
                aria-checked={isOn}
                // 꺼져 있으면 isOn 이 모두 false 라, 틀 곡(없으면 첫 곡)을 기준으로 Tab 자리를 하나 둔다
                tabIndex={bgm.track?.id === track.id ? 0 : -1}
                className="md-bgm__item"
                onClick={() => bgm.choose(track.id)}
              >
                {/* biome-ignore lint/performance/noImgElement: 같은 origin 프록시 파일 — next/image 최적화를 거치지 않는다 */}
                <img className="md-bgm__art" src={track.image_url} alt="" width={64} height={64} loading="lazy" />
                <span className="md-bgm__bd">
                  <b>{track.title}</b>
                  {track.description && <span>{track.description}</span>}
                </span>
                <span className="md-bgm__radio" aria-hidden="true">
                  {isOn && <CheckIcon size={16} weight="bold" />}
                </span>
              </button>
            );
          })}
        </div>
        {bgm.isBlocked && <p className="md-bgm__note">기기에서 소리를 막았어요. 곡을 한 번 눌러 주세요.</p>}
        <p className="md-bgm__note">설정은 이 기기에만 저장돼요. 무음 모드에서는 소리가 나지 않을 수 있어요.</p>
      </div>
    </DialogSheet>
  );
}

/** 표지의 "배경음 · 곡 이름" 줄 */
export function BgmRow({ bgm, onOpen }: { bgm: Bgm; onOpen: () => void }) {
  if (bgm.tracks.length === 0) return null;
  return (
    <div className="md-bgm-row">
      <span>배경음</span>
      <button type="button" className="md-bgm-chip" onClick={onOpen} aria-haspopup="dialog">
        {bgm.prefs.isOn ? (
          <MusicNotesIcon size={20} aria-hidden="true" />
        ) : (
          <SpeakerSlashIcon size={20} aria-hidden="true" />
        )}
        {bgm.prefs.isOn && bgm.track ? bgm.track.title : "꺼짐"}
      </button>
    </div>
  );
}

/** 화면 머리 오른쪽의 음악 버튼(표지·단계·마침). 켜짐/꺼짐이 아이콘으로 보이고, 누르면 배경음 설정 시트가 올라온다 */
export function BgmButton({ bgm, onOpen }: { bgm: Bgm; onOpen: () => void }) {
  if (bgm.tracks.length === 0) return null;
  const isOn = bgm.prefs.isOn;
  const label = isOn && bgm.track ? `배경음 켜짐: ${bgm.track.title}` : "배경음 꺼짐";
  return (
    <button
      type="button"
      className="md-bgm-pill"
      aria-label={`${label} · 설정 열기`}
      aria-haspopup="dialog"
      data-on={isOn || undefined}
      data-playing={bgm.isPlaying || undefined}
      onClick={onOpen}
    >
      {isOn ? <MusicNotesIcon size={22} aria-hidden="true" /> : <SpeakerSlashIcon size={22} aria-hidden="true" />}
      <CaretDownIcon size={16} weight="bold" aria-hidden="true" />
    </button>
  );
}
