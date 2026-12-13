import { AiDailyList } from "@/features/hoondok/ai-daily/ai-daily-list";

function calendarDate(value: string | string[] | undefined): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return;
  const day = new Date(`${value}T00:00:00Z`);
  if (Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value) return value;
}

export default async function Page({ searchParams }: { searchParams: Promise<{ date?: string | string[] }> }) {
  const date = calendarDate((await searchParams).date);
  return <AiDailyList key={date ?? "calendar"} initialDate={date} />;
}
