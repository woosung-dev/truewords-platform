export function ReadingScene({ decorative = false }: { decorative?: boolean }) {
  return (
    // biome-ignore lint/performance/noImgElement: 서비스워커가 정적 자산 경로로 제공하는 그림
    <img
      className="reading-scene"
      src="/hoondok/photos/first-reading.webp"
      width={1536}
      height={1024}
      alt={decorative ? "" : "아침 햇살이 드는 창가에 펼쳐진 책과 붉은 책갈피"}
      fetchPriority="high"
    />
  );
}
