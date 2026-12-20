import { OfficialEditPage } from "@/features/hoondok/official-jeongseongs/official-form";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OfficialEditPage id={id} />;
}
