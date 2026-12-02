import { AiDailyEditor } from "@/features/hoondok/ai-daily/ai-daily-editor";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AiDailyEditor id={id} />;
}
