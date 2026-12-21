import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import type { CardPhoto, CardPhotoInput } from "@truewords/api-client-ts/types";
import { useState } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { hoondokRequest } from "../api-client";

const PATH = "/hoondok/me/card-photos";
export const PHOTO_LIMIT = 2;

class PhotoInputError extends Error {}

async function decode(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

// 원본과 위치 정보는 남기지 않고 카드에 쓸 크기로 다시 그린다.
export async function resizePhoto(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 15 * 1024 * 1024)
    throw new PhotoInputError("15MB 이하의 JPG, PNG, WebP 사진을 골라 주세요.");
  const url = URL.createObjectURL(file);
  try {
    const image = await decode(url);
    const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    let data = canvas.toDataURL("image/jpeg", 0.85);
    for (const quality of [0.72, 0.56, 0.4, 0.25]) {
      if (data.length <= 960000) break;
      data = canvas.toDataURL("image/jpeg", quality);
    }
    if (!data.startsWith("data:image/jpeg;")) throw new Error();
    return data.split(",")[1];
  } catch {
    throw new PhotoInputError("사진을 읽지 못했어요. 다른 사진을 골라 주세요.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function usePersonalPhotos() {
  const { user } = useCurrentUser();
  const owner = user?.id;
  const query = useQuery({
    queryKey: ["hoondok", "card-photos", owner],
    queryFn: () => hoondokRequest<CardPhoto[]>(PATH),
    enabled: !!owner,
    retry: false,
    gcTime: 0,
  });
  const items = owner ? (query.data ?? []) : [];
  const [id, select] = useState<string>();
  const current = items.find((item) => item.id === id);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function add(file: File) {
    if (!owner || busy || items.length >= PHOTO_LIMIT) return;
    setBusy(true);
    setNotice("");
    try {
      const jpeg = await resizePhoto(file);
      const photo = await hoondokRequest<CardPhoto>(PATH, {
        method: "POST",
        body: JSON.stringify({ owner, jpeg } satisfies CardPhotoInput),
      });
      await query.refetch();
      select(photo.id);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        await query.refetch();
        setNotice("이미 등록한 사진이거나 두 장을 모두 채웠어요.");
      } else if (error instanceof PhotoInputError) setNotice(error.message);
      else setNotice("사진을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!owner || busy || !current) return;
    setBusy(true);
    setNotice("");
    try {
      await hoondokRequest<void>(`${PATH}/${current.id}`, { method: "DELETE" });
      select(undefined);
      await query.refetch();
    } catch {
      setNotice("사진을 삭제하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return {
    owner,
    items,
    id: current?.id,
    selected: current ? `data:image/jpeg;base64,${current.jpeg}` : undefined,
    select,
    notice,
    busy,
    add,
    remove,
    query,
  };
}

// 서버에서 권리 확인 후 그린 글과 출처를 기기의 사진 위에 합친다.
export async function composePhoto(photo: string, overlay: Blob) {
  const url = URL.createObjectURL(overlay);
  try {
    const [image, layer] = await Promise.all([decode(photo), decode(url)]);
    const canvas = document.createElement("canvas");
    const w = layer.naturalWidth;
    canvas.width = w;
    const h = layer.naturalHeight;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    const scale = Math.max(w / image.width, h / image.height);
    const iw = image.width * scale,
      ih = image.height * scale;
    ctx.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih);
    ctx.drawImage(layer, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("png")))),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
