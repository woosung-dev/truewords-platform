import { NoticeEditPage } from "@/features/hoondok/notices/notice-form";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <NoticeEditPage id={id} />;
}
